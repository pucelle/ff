/** Lifecycle of a reusable connection. Disposal is permanent. */
export enum SocketState {
	Disconnected,
	Connecting,
	Connected,
	Disconnecting,
	Retrying,
	Disposed,
}


/** A fresh URL can be obtained for every attempt, including retries. */
export type SocketURL = string | ((signal: AbortSignal) => string | Promise<string>)


/** Native closure details or a local failure reported with code 1006. */
export interface SocketCloseInfo {

	/** WebSocket close code. */
	code: number

	/** Peer reason or local failure description. */
	reason: string

	/** Whether the native closing handshake succeeded. */
	wasClean: boolean

	/** Whether the caller ended or replaced this session. */
	manual: boolean
}


/** Socket timing options are in milliseconds. */
export interface SocketOptions {

	/** Deadline including URL resolution. Defaults to 10 seconds. */
	connectTimeout?: number

	/** Default response deadline. Defaults to 30 seconds. */
	requestTimeout?: number

	/** Outbound idle interval before a ping. Zero disables heartbeat monitoring. */
	heartbeatInterval?: number

	/** Maximum inbound silence, independent of outgoing activity. */
	heartbeatTimeout?: number

	/** Plain text ping and acknowledgement. Defaults to p. */
	heartbeatMessage?: string

	/** Retry unintentional disconnections by default. */
	autoReconnect?: boolean

	/** Initial backoff in milliseconds. */
	retryDelay?: number

	/** Upper bound including jitter. */
	maxRetryDelay?: number

	/** Random fractional variation around the exponential delay. */
	retryJitter?: number

	/** Delay before reporting a prolonged outage. */
	longRetryDelay?: number

	/** Maximum outstanding requests. Defaults to 256. */
	maxPendingRequests?: number

	/** Maximum queued UTF-8 bytes including the next message. Defaults to 1 MiB. */
	maxBufferedAmount?: number

	/** Additional application policy for non-manual closures. */
	shouldRetry?: (info: SocketCloseInfo) => boolean
}


/** Per-call controls. Cancellation cannot retract a message already sent. */
export interface SocketRequestOptions {

	/** Override response timeout in milliseconds. */
	timeout?: number

	/** Cancel the local wait. */
	signal?: AbortSignal
}


/** Events describe transport state independently of document synchronization. */
export interface SocketEvents<Broadcast> {

	/** Native connection opened. */
	connected: () => void

	/** An attempt or active connection ended. */
	disconnected: (info: SocketCloseInfo) => void

	/** When begin to retry. */
	retrying: () => void

	/** 
	 * Connected after a long time of retrying.
	 * How long is determined by option `retrySecondsBecomeLong`.
	 */
	'after-long-retrying': () => void

	/** 
	 * Retrying for a long time.
	 * How long is determined by option `retrySecondsBecomeLong`.
	 */
	'retrying-for-long': () => void

	/**
	 * After got any types message, include response or broadcast.
	 * Excluded heartbeat acknowledgements.
	 */
	message: (message: string) => void

	/** After got a decoded message without a request ID. */
	broadcast: (data: Broadcast[keyof Broadcast]) => void

	/** Invalid frame, decoder failure or unmatched response. */
	'protocol-error': (error: Error) => void

	/** Native error, URL resolution failure or heartbeat send failure. */
	error: (error: Error) => void
}
