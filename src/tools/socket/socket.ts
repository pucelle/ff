import {EventFirer} from 'lupos'
import {Timeout} from '../time-control'
import {SocketRequests} from './socket-request'
import {SocketRetry} from './socket-retry'
import {SocketCloseInfo, SocketEvents, SocketOptions, SocketRequestOptions, SocketState, SocketURL} from './socket-types'


/** Default wire settings. All durations are in milliseconds. */
const DEFAULTS: Required<SocketOptions> = {
	connectTimeout: 10000,
	requestTimeout: 30000,
	heartbeatInterval: 10000,
	heartbeatTimeout: 30000,
	heartbeatMessage: 'p',
	autoReconnect: true,
	retryDelay: 1000,
	maxRetryDelay: 30000,
	retryJitter: 0.25,
	longRetryDelay: 20000,
	maxPendingRequests: 256,
	maxBufferedAmount: 1024 * 1024,
	shouldRetry: () => true,
}


/** JSON request/response transport. Subclasses supply the protocol's request ID fields. */
export abstract class Socket<Request = {}, Response = {}, Broadcast = {}, BroadcastBack = {}>
	extends EventFirer<SocketEvents<Broadcast>>
{

	/** Settings are fixed for the lifetime of the transport. */
	readonly options: Readonly<Required<SocketOptions>>

	/** Current lifecycle state. */
	private status = SocketState.Disconnected

	/** Native connection for the active attempt only. */
	private ws: WebSocket | null = null

	/** Source retained only while connected or reconnecting. */
	private source: SocketURL | null = null

	/** Identity and cancellation signal for an attempt, including URL resolution. */
	private attempt: AbortController | null = null

	/** Waiters share the next open or failure, without registering event listeners. */
	private opening?: PromiseWithResolvers<void>

	/** Completion of the logical connection, including cancellation of a retry wait. */
	private closing?: PromiseWithResolvers<void>

	/** Timers and online listener for the current outage. */
	private retry: SocketRetry

	/** Deadline for URL resolution and opening. */
	private connectTimer: Timeout

	/** Outbound idle deadline. */
	private heartbeat: Timeout

	/** Independent inbound silence deadline. */
	private silence: Timeout

	/** Last inbound activity for background-tab recovery. */
	private receivedAt = 0

	/** IDs are never reused across reconnects. */
	private nextId = 1

	/** Pending request deadlines and abort handlers. */
	private requests = new SocketRequests()

	/** Measure frame size in wire bytes. */
	private encoder = new TextEncoder()

	constructor(options: SocketOptions = {}) {
		super()

		this.options = Object.freeze({...DEFAULTS, ...options})

		this.retry = new SocketRetry(
			() => this.startAttempt(),
			() => this.fire('retrying-for-long'),
			this.options.longRetryDelay
		)

		this.connectTimer = new Timeout(() => this.fail('Connection timed out'), this.options.connectTimeout)
		this.heartbeat = new Timeout(() => this.ping(), this.options.heartbeatInterval)
		this.silence = new Timeout(() => this.fail('Heartbeat timed out'), this.options.heartbeatTimeout)
	}

	/** Current transport state. */
	get state() {
		return this.status
	}

	/** Whether a connection or retry is active. */
	get running() {
		return this.attempt !== null || this.status === SocketState.Retrying
	}

	/** Bytes awaiting native transmission. */
	get bufferedAmount() {
		return this.ws?.bufferedAmount ?? 0
	}

	/** Start a session. The promise follows the first attempt. Later retries emit events. */
	connect(source: SocketURL): Promise<void> {
		if (this.status === SocketState.Disposed) {
			return Promise.reject(new Error('Socket disposed'))
		}

		if (this.status === SocketState.Disconnecting) {
			return Promise.reject(new Error('Socket is disconnecting'))
		}

		if (this.running) {
			this.disconnect()
			if (!this.isAvailable()) {
				return Promise.reject(new Error('Connection superseded'))
			}
		}

		this.source = source
		let opening = this.opening = Promise.withResolvers<void>()
		this.startAttempt()
		return opening.promise
	}

	/** Reentrant disconnect listeners may have started another session or disposed this one. */
	private isAvailable() {
		return this.status === SocketState.Disconnected
	}

	/** Wait for the current or next scheduled attempt. */
	untilConnected(): Promise<void> {
		if (this.status === SocketState.Connected) {
			return Promise.resolve()
		}
		if (!this.running) {
			return Promise.reject(new Error('Socket is not connecting'))
		}

		this.opening ??= Promise.withResolvers<void>()
		return this.opening.promise
	}

	/** Wait for the current attempt to end, independently of a subsequent retry. */
	untilDisconnected(): Promise<void> {
		if (!this.running) {
			return Promise.resolve()
		}

		this.closing ??= Promise.withResolvers<void>()
		return this.closing.promise
	}

	/** Resolve fresh credentials for every attempt. Stale callbacks cannot touch a replacement. */
	private async startAttempt() {
		let source = this.source
		if (source === null || this.attempt) {
			return
		}

		let attempt = this.attempt = new AbortController()
		this.status = SocketState.Connecting
		this.connectTimer.start()

		try {
			let url = typeof source === 'function' ? await source(attempt.signal) : source
			if (attempt !== this.attempt) {
				return
			}

			let ws = this.ws = new WebSocket(url)

			ws.onopen = () => {
				if (this.attempt === attempt && this.status === SocketState.Connecting) {
					this.open()
				}
			}

			ws.onmessage = event => {
				if (this.attempt === attempt && this.status === SocketState.Connected) {
					this.receive(event.data)
				}
			}

			ws.onclose = event => {
				if (this.attempt === attempt) {
					let {code, reason, wasClean} = event
					this.end({code, reason, wasClean, manual: false})
				}
			}

			ws.onerror = () => {
				// Native close follows error and carries the peer's code and reason.
				if (this.attempt === attempt) {
					this.fire('error', new Error('WebSocket error'))
				}
			}
		}
		catch (error) {
			if (this.attempt === attempt) {
				this.fail(error instanceof Error ? error.message : String(error))
			}
		}
	}

	/** Complete the handshake before notifying consumers. */
	private open() {
		let attempt = this.attempt
		let prolonged = this.retry.reset()
		this.connectTimer.cancel()
		this.status = SocketState.Connected
		this.opening?.resolve()
		this.opening = undefined

		if (this.options.heartbeatInterval > 0) {
			this.heartbeat.start()
			this.noteActivity()
			globalThis.document?.addEventListener('visibilitychange', this.checkSilence)
		}

		this.fire('connected')

		if (prolonged && this.attempt === attempt) {
			this.fire('after-long-retrying')
		}
	}

	/** Detect stale connections immediately after suspended timers resume. */
	private checkSilence = () => {
		if (Date.now() - this.receivedAt >= this.options.heartbeatTimeout) {
			this.fail('Heartbeat timed out')
		}
	}

	/** Only incoming frames extend the liveness deadline. */
	private noteActivity() {
		this.receivedAt = Date.now()
		this.silence.reset()
	}

	/** Send an idle ping without creating a pending request. */
	private ping() {
		try {
			this.sendWSMessage(this.options.heartbeatMessage)
		}
		catch (error) {
			this.fire('error', error instanceof Error ? error : new Error(String(error)))
		}
	}

	/** Check outgoing pressure before handing off a frame. No implicit buffering or replay. */
	protected sendWSMessage(message: string): void {
		let ws = this.ws
		if (!ws || ws.readyState !== WebSocket.OPEN || this.status !== SocketState.Connected) {
			throw new Error('Socket is not connected')
		}

		if (this.bufferedAmount + this.encoder.encode(message).length > this.options.maxBufferedAmount) {
			throw new Error('Socket buffer limit exceeded')
		}

		ws.send(message)

		if (this.ws === ws && this.options.heartbeatInterval > 0) {
			this.heartbeat.reset()
		}
	}

	/** Return null or undefined for a broadcast. Numeric strings are normalized on receipt. */
	protected abstract getRequestId(data: Broadcast[keyof Broadcast] | Response[keyof Response]): number | string | null | undefined

	/** Stamp a private copy of the request in the protocol's wire format. */
	protected abstract setRequestId(data: Request[keyof Request], id: number): void

	/** Override for application-specific validation before dispatch. */
	protected decodeMessage(message: string): Broadcast[keyof Broadcast] | Response[keyof Response] {
		let data = JSON.parse(message)
		if (!data || typeof data !== 'object' || Array.isArray(data)) {
			throw new Error('Expected a JSON object')
		}

		return data
	}

	/** Classify once. Invalid or late replies must never become broadcasts. */
	private receive(message: unknown) {
		if (this.options.heartbeatInterval > 0) {
			this.noteActivity()
			if (message === this.options.heartbeatMessage) {
				return
			}
		}

		if (typeof message !== 'string') {
			this.fire('protocol-error', new Error('Expected a text frame'))
			return
		}

		let data: Broadcast[keyof Broadcast] | Response[keyof Response]
		let id: string | number | null | undefined

		try {
			data = this.decodeMessage(message)
			id = this.getRequestId(data)
		}
		catch (error) {
			this.fire('protocol-error', error instanceof Error ? error : new Error(String(error)))
			return
		}

		let attempt = this.attempt

		if (id != null && !this.resolveResponse(id, data)) {
			this.fire('protocol-error', new Error('Invalid or unknown response ID'))
			return
		}

		this.fire('message', message)

		if (id == null && this.attempt === attempt) {
			this.fire('broadcast', data as Broadcast[keyof Broadcast])
		}
	}

	/** Accept decimal string IDs from JSON peers without coercing arbitrary values. */
	private resolveResponse(id: number | string, data: unknown): boolean {
		if (typeof id === 'string' && /^\d+$/.test(id)) {
			id = Number(id)
		}

		return typeof id === 'number' && this.requests.resolve(id, data)
	}

	/** Send once on the active connection. The application decides whether retries are safe. */
	async request<K extends keyof Request & keyof Response>(
		data: Request[K],
		options: SocketRequestOptions = {}
	): Promise<Response[K]> {
		if (this.requests.size >= this.options.maxPendingRequests) {
			throw new Error('Pending request limit exceeded')
		}

		let id = this.nextId++
		let copy = structuredClone(data)
		this.setRequestId(copy, id)
		let message = JSON.stringify(copy)
		let timeout = options.timeout ?? this.options.requestTimeout

		return this.requests.send(id, () => this.sendWSMessage(message), timeout, options.signal)
	}

	/** Reply to a server broadcast on the current session. */
	async sendBack(data: BroadcastBack[keyof BroadcastBack]): Promise<void> {
		this.sendWSMessage(JSON.stringify(data))
	}

	/** Stop the session, including scheduled retries. The socket remains reusable. */
	disconnect(): void {
		if (this.running) {
			this.end({code: 1000, reason: 'Disconnected', wasClean: false, manual: true})
		}
	}

	/** Permanently release all transport resources and listeners. */
	dispose(): void {
		if (this.running) {
			this.end({code: 1000, reason: 'Disposed', wasClean: false, manual: true}, true)
		}
		else {
			this.status = SocketState.Disposed
		}

		this.removeAllListeners()
	}

	/** A local deadline or failed connection has no native close handshake. */
	private fail(reason: string) {
		let attempt = this.attempt
		if (attempt) {
			this.end({code: 1006, reason, wasClean: false, manual: false})
			this.fire('error', new Error(reason))
		}
	}

	/** Invalidate this attempt before callbacks can issue another connection. */
	private end(info: SocketCloseInfo, dispose = false) {
		let ws = this.ws
		let attempt = this.attempt
		this.status = SocketState.Disconnecting
		this.ws = null
		this.attempt = null
		this.connectTimer.cancel()
		this.heartbeat.cancel()
		this.silence.cancel()

		globalThis.document?.removeEventListener('visibilitychange', this.checkSilence)

		if (ws) {
			ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
			ws.close()
		}

		let error = new Error(info.reason || 'Disconnected')
		this.requests.clear(error)
		this.opening?.reject(error)
		this.opening = undefined
		this.closing?.resolve()
		this.closing = undefined

		let retry = false
		let policyError: Error | undefined

		if (!info.manual && this.options.autoReconnect) {
			try {
				retry = this.options.shouldRetry(info)
			}
			catch (error) {
				policyError = error instanceof Error ? error : new Error(String(error))
			}
		}

		dispose ||= this.state === SocketState.Disposed

		let first = false
		if (retry && !dispose) {
			this.status = SocketState.Retrying
			first = this.retry.schedule(this.options)
		}
		else {
			this.retry.reset()
			this.source = null
			this.status = dispose ? SocketState.Disposed : SocketState.Disconnected
		}

		attempt?.abort()
		if (attempt) {
			this.fire('disconnected', info)
		}

		if (policyError) {
			this.fire('error', policyError)
		}
		
		if (first && this.status === SocketState.Retrying) {
			this.fire('retrying')
		}
	}
}
