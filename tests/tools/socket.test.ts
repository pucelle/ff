import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {Socket, SocketOptions, SocketState} from '../../src'


/** Simulate native events without opening a network connection. */
class FakeWebSocket {

	/** Open readyState. */
	static OPEN = 1

	/** All attempts, including abandoned connections. */
	static instances: FakeWebSocket[] = []

	/** URL resolved for this attempt. */
	url: string

	/** Native connection status. */
	readyState = 0

	/** Simulated native send backlog. */
	bufferedAmount = 0

	/** Frames handed to the native socket. */
	sent: string[] = []

	/** Native callbacks. */
	onopen?: () => void
	onmessage?: (event: {data: unknown}) => void
	onerror?: () => void
	onclose?: (event: {code: number, reason: string, wasClean: boolean}) => void

	constructor(url: string) {
		this.url = url
		FakeWebSocket.instances.push(this)
	}

	/** Complete the handshake. */
	open() {
		this.readyState = 1
		this.onopen?.()
	}

	/** Deliver a native frame. */
	receive(data: unknown) {
		this.onmessage?.({data})
	}

	/** Record a text frame. */
	send(message: string) {
		this.sent.push(message)
	}

	/** Simulate a peer or client close. */
	close(code = 1006, wasClean = false) {
		this.readyState = 3
		this.onclose?.({code, reason: 'closed', wasClean})
	}
}


/** Test protocol with nested IDs, like Treks. */
interface Packet {
	options?: {req_id?: number | string}
	value: string
}


/** Exercise all four typed channels through a single action. */
type Actions = {edit: Packet}


/** Keep the wire format entirely in the protocol subclass. */
class TestSocket extends Socket<Actions, Actions, Actions, Actions> {

	/** Missing IDs represent broadcasts. */
	protected getRequestId(data: Packet) {
		return data.options?.req_id
	}

	/** Only the private outbound copy should be changed. */
	protected setRequestId(data: Packet, id: number) {
		data.options ??= {}
		data.options.req_id = id
	}
}


/** Create an open session with predictable backoff. */
async function connected(options: SocketOptions = {}) {
	let socket = new TestSocket({retryJitter: 0, ...options})
	let ready = socket.connect('first')
	let ws = latest()
	ws.open()
	await ready
	return {socket, ws}
}

/** Most recent attempted connection. */
function latest() {
	return FakeWebSocket.instances.at(-1)!
}


beforeEach(() => {
	vi.useFakeTimers()
	FakeWebSocket.instances = []
	vi.stubGlobal('WebSocket', FakeWebSocket)
})

afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
	vi.useRealTimers()
})


describe('Socket lifecycle', () => {
	it('aborts stale URL factories and permanently disposes waiters', async () => {
		let socket = new TestSocket()
		let url = Promise.withResolvers<string>()
		let factory = vi.fn((_signal: AbortSignal) => url.promise)
		let first = socket.connect(factory)
		let finished = socket.untilDisconnected()
		let second = socket.connect('replacement')
		await expect(first).rejects.toThrow('Disconnected')
		await finished
		expect(factory.mock.calls[0][0].aborted).toBe(true)
		url.resolve('obsolete')
		await Promise.resolve()
		expect(FakeWebSocket.instances).toHaveLength(1)
		expect(latest().url).toBe('replacement')
		socket.dispose()
		await expect(second).rejects.toThrow('Disposed')
		await expect(socket.connect('again')).rejects.toThrow('disposed')
		expect(socket.state).toBe(SocketState.Disposed)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('rejects pending calls and ignores stale native callbacks after replacement', async () => {
		let {socket, ws} = await connected()
		let oldClose = ws.onclose!
		let oldMessage = ws.onmessage!
		let broadcast = vi.fn()
		socket.on('broadcast', broadcast)
		let request = socket.request({value: 'old'})
		let next = socket.connect('other')
		latest().open()
		await next
		await expect(request).rejects.toThrow('Disconnected')
		oldClose({code: 1006, wasClean: false, reason: ''})
		oldMessage({data: '{"value":"stale"}'})
		expect(socket.state).toBe(SocketState.Connected)
		expect(latest().sent).toEqual([])
		expect(broadcast).not.toHaveBeenCalled()
		socket.dispose()
	})

	it('times out the actual native attempt and clears every waiter', async () => {
		let socket = new TestSocket({connectTimeout: 20, autoReconnect: false})
		let opening = socket.connect('slow')
		expect(socket.untilConnected()).toBe(opening)
		vi.advanceTimersByTime(20)
		await expect(opening).rejects.toThrow('Connection timed out')
		expect(latest().readyState).toBe(3)
		expect(socket.state).toBe(SocketState.Disconnected)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('cancels retry timers and online listeners on disconnect', async () => {
		let {socket, ws} = await connected()
		let remove = vi.spyOn(globalThis, 'removeEventListener')
		ws.close()
		expect(socket.state).toBe(SocketState.Retrying)
		let waiting = socket.untilConnected()
		socket.disconnect()
		await expect(waiting).rejects.toThrow('Disconnected')
		expect(remove).toHaveBeenCalledWith('online', expect.any(Function))
		globalThis.dispatchEvent(new Event('online'))
		vi.advanceTimersByTime(60000)
		expect(FakeWebSocket.instances).toHaveLength(1)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('retries clean peer restarts, caps exponential delays and resets after recovery', async () => {
		let {socket, ws} = await connected({retryDelay: 100, maxRetryDelay: 150, longRetryDelay: 180})
		let events: string[] = []
		for (let type of ['retrying', 'retrying-for-long', 'after-long-retrying'] as const) {
			socket.on(type, () => events.push(type))
		}

		ws.close(1012, true)
		vi.advanceTimersByTime(100)
		expect(FakeWebSocket.instances).toHaveLength(2)
		latest().close()
		vi.advanceTimersByTime(149)
		expect(FakeWebSocket.instances).toHaveLength(2)
		vi.advanceTimersByTime(1)
		latest().open()
		latest().close()
		vi.advanceTimersByTime(100)
		expect(FakeWebSocket.instances).toHaveLength(4)
		latest().open()
		expect(events).toEqual(['retrying', 'retrying-for-long', 'after-long-retrying', 'retrying'])
		socket.dispose()
		expect(vi.getTimerCount()).toBe(0)
	})

	it('refreshes credentials and cancels backoff on online', async () => {
		let socket = new TestSocket()
		let calls = 0
		let first = socket.connect(async () => 'session-' + ++calls)
		await Promise.resolve()
		latest().open()
		await first
		latest().close()
		let next = socket.untilConnected()
		globalThis.dispatchEvent(new Event('online'))
		await Promise.resolve()
		expect(latest().url).toBe('session-2')
		latest().open()
		await next
		socket.dispose()
		expect(vi.getTimerCount()).toBe(0)
	})

	it('lets the application stop retries by close code', async () => {
		let {socket, ws} = await connected({shouldRetry: info => info.code !== 4001})
		let closed = vi.fn()
		socket.on('disconnected', closed)
		ws.onerror?.()
		ws.close(4001, true)
		expect(closed).toHaveBeenCalledExactlyOnceWith({manual: false, code: 4001, wasClean: true, reason: 'closed'})
		expect(socket.running).toBe(false)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('recovers from a failed credential lookup and ignores abandoned factories', async () => {
		let socket = new TestSocket({retryDelay: 10, retryJitter: 0})
		let factory = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('fresh')
		await expect(socket.connect(factory)).rejects.toThrow('offline')
		expect(socket.state).toBe(SocketState.Retrying)
		await vi.advanceTimersByTimeAsync(10)
		expect(latest().url).toBe('fresh')
		latest().open()
		socket.dispose()
		expect(vi.getTimerCount()).toBe(0)
	})

	it('releases a timed-out URL lookup even if it ignores cancellation', async () => {
		let socket = new TestSocket({connectTimeout: 50, autoReconnect: false})
		let pending = Promise.withResolvers<string>()
		let opening = socket.connect(() => pending.promise)
		vi.advanceTimersByTime(50)
		await expect(opening).rejects.toThrow('timed out')
		pending.resolve('late')
		await Promise.resolve()
		expect(FakeWebSocket.instances).toHaveLength(0)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('stops safely if the retry policy throws', async () => {
		let {socket, ws} = await connected({
			shouldRetry() {
				throw new Error('policy failure')
			},
		})

		let error = vi.fn()
		socket.on('error', error)
		ws.close()
		expect(error).toHaveBeenCalledOnce()
		expect(socket.state).toBe(SocketState.Disconnected)
		expect(vi.getTimerCount()).toBe(0)
	})

	it('does not let outgoing edits mask missing heartbeats', async () => {
		let {socket, ws} = await connected({heartbeatInterval: 10, heartbeatTimeout: 30})
		vi.advanceTimersByTime(10)
		expect(ws.sent).toEqual(['p'])
		ws.receive('p')
		for (let i = 0; i < 5; i++) {
			vi.advanceTimersByTime(5)
			await socket.sendBack({value: 'edit'})
		}

		expect(socket.state).toBe(SocketState.Connected)
		vi.advanceTimersByTime(5)
		expect(socket.state).toBe(SocketState.Retrying)
		socket.dispose()
	})

	it('checks the inbound deadline after a suspended browser resumes', async () => {
		let {socket} = await connected()
		vi.setSystemTime(Date.now() + 60000)
		document.dispatchEvent(new Event('visibilitychange'))
		expect(socket.state).toBe(SocketState.Retrying)
		socket.dispose()
	})
})


describe('Socket messages', () => {
	it('matches numeric string IDs without mutating the caller or leaking timers', async () => {
		let {socket, ws} = await connected({heartbeatInterval: 0})
		let data = {options: {}, value: 'a'}
		let first = socket.request(data)
		let second = socket.request({value: 'b'})
		expect(data.options).toEqual({})
		ws.receive('{"options":{"req_id":"2"},"value":"second"}')
		ws.receive('{"options":{"req_id":1},"value":"first"}')
		expect((await first).value).toBe('first')
		expect((await second).value).toBe('second')
		expect(vi.getTimerCount()).toBe(0)
		socket.dispose()
	})

	it('registers before send and clears a native send failure', async () => {
		let {socket, ws} = await connected({heartbeatInterval: 0})
		ws.send = message => ws.receive(message)
		expect((await socket.request({value: 'echo'})).value).toBe('echo')
		ws.send = () => {
			throw new Error('send failed')
		}
		await expect(socket.request({value: 'bad'})).rejects.toThrow('send failed')
		expect(vi.getTimerCount()).toBe(0)
		socket.dispose()
	})

	it('reports invalid messages, unknown IDs and duplicate replies separately from broadcasts', async () => {
		let {socket, ws} = await connected()
		let error = vi.fn()
		let broadcast = vi.fn()
		socket.on('protocol-error', error)
		socket.on('broadcast', broadcast)
		for (let frame of ['{', 'null', '[]', 123, '{"options":{"req_id":0}}', '{"options":{"req_id":"bad"}}']) {
			ws.receive(frame)
		}

		let request = socket.request({value: 'x'})
		ws.receive(ws.sent[0])
		ws.receive(ws.sent[0])
		await request
		ws.receive('{"value":"ok"}')
		expect(error).toHaveBeenCalledTimes(7)
		expect(broadcast).toHaveBeenCalledExactlyOnceWith({value: 'ok'})
		socket.dispose()
	})

	it('supports per-request abort and deadlines without closing the session', async () => {
		let {socket, ws} = await connected({heartbeatInterval: 0})
		let controller = new AbortController()
		let request = socket.request({value: 'a'}, {signal: controller.signal})
		controller.abort()
		await expect(request).rejects.toMatchObject({name: 'AbortError'})
		await expect(socket.request({value: 'b'}, {signal: controller.signal})).rejects.toMatchObject({name: 'AbortError'})
		expect(ws.sent).toHaveLength(1)
		let timed = socket.request({value: 'c'}, {timeout: 15})
		vi.advanceTimersByTime(15)
		await expect(timed).rejects.toThrow('timed out')
		expect(socket.state).toBe(SocketState.Connected)
		expect(vi.getTimerCount()).toBe(0)
		socket.dispose()
	})

	it('bounds pending requests and queued UTF-8 bytes', async () => {
		let {socket, ws} = await connected({maxPendingRequests: 1, maxBufferedAmount: 100})
		let first = socket.request({value: 'a'})
		await expect(socket.request({value: 'b'})).rejects.toThrow('Pending')
		ws.receive(ws.sent[0])
		await first
		ws.bufferedAmount = 86
		expect(socket.bufferedAmount).toBe(86)
		await expect(socket.sendBack({value: '字'})).rejects.toThrow('buffer')
		await expect(socket.request({value: 'c'})).rejects.toThrow('buffer')
		expect(ws.sent).toHaveLength(1)
		socket.disconnect()
		await expect(socket.request({value: 'd'})).rejects.toThrow('not connected')
		expect(vi.getTimerCount()).toBe(0)
	})
})
