import {Timeout} from '../time-control'
import type {SocketOptions} from './socket-types'


/** One retry sequence spans all failed attempts until open or explicit shutdown. */
export class SocketRetry {

	/** Next delay before jitter, reset at the end of each outage. */
	private delay: number | null = null

	/** Wake up on either the next timer or the browser returning online. */
	private timer: Timeout

	/** Independent deadline across repeated connection attempts. */
	private longTimer: Timeout

	/** Whether recovery should notify prolonged-outage listeners. */
	private prolonged = false

	constructor(retry: () => void, onLong: () => void, delay: number) {
		this.timer = new Timeout(() => {
			this.cancelWait()
			retry()
		}, 0)

		this.longTimer = new Timeout(() => {
			this.prolonged = true
			onLong()
		}, delay)
	}

	/** Schedule a single wakeup and report whether the outage just started. */
	schedule(options: Required<SocketOptions>): boolean {
		let first = this.delay === null
		if (first) {
			this.longTimer.start()
		}

		let base = this.delay ?? options.retryDelay
		this.delay = Math.min(base * 2, options.maxRetryDelay)
		let variation = 1 + (2 * Math.random() - 1) * options.retryJitter
		this.timer.ms = Math.min(options.maxRetryDelay, base * variation)
		this.timer.start()

		globalThis.addEventListener?.('online', this.online)

		return first
	}

	/** Start immediately when connectivity returns. */
	private online = () => {
		this.timer.flush()
	}

	/** Remove the losing wakeup source as well as the winning one. */
	private cancelWait() {
		this.timer.cancel()
		globalThis.removeEventListener?.('online', this.online)
	}

	/** End an outage, returning whether it was prolonged. */
	reset(): boolean {
		let prolonged = this.prolonged
		this.cancelWait()
		this.longTimer.cancel()
		this.delay = null
		this.prolonged = false
		
		return prolonged
	}
}
