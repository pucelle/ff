/** Settle one request and release its timer and abort listener. */
type Complete = (value: unknown, error?: Error) => void


/** Correlate responses only within the current connection. Never replay writes. */
export class SocketRequests {

	/** Handlers indexed by the local request ID. */
	private handlers = new Map<number, Complete>()

	/** Number of outstanding calls. */
	get size() {
		return this.handlers.size
	}

	/** Register before sending so even an immediate reply can settle the promise. */
	send<T>(id: number, send: () => void, timeout: number, signal?: AbortSignal): Promise<T> {
		return new Promise<T>((resolve, reject) => {
			let handlers = this.handlers
			let timer = setTimeout(() => complete(undefined, new Error('Request timed out')), timeout)

			/** Cancellation ends only this request. */
			function abort() {
				complete(undefined, new DOMException('Request cancelled', 'AbortError'))
			}

			/** Every completion path releases the same resources exactly once. */
			function complete(value: unknown, error?: Error) {
				if (!handlers.delete(id)) {
					return
				}

				clearTimeout(timer)
				signal?.removeEventListener('abort', abort)
				if (error) {
					reject(error)
				}
				else {
					resolve(value as T)
				}
			}

			handlers.set(id, complete)

			if (signal?.aborted) {
				abort()
				return
			}

			signal?.addEventListener('abort', abort)

			try {
				send()
			}
			catch (error) {
				complete(undefined, error instanceof Error ? error : new Error(String(error)))
			}
		})
	}

	/** Return false for duplicate, late or unknown responses. */
	resolve(id: number, value: unknown): boolean {
		let complete = this.handlers.get(id)
		complete?.(value)
		
		return !!complete
	}

	/** Reject all remaining calls on shutdown or replacement. */
	clear(error: Error) {
		for (let complete of this.handlers.values()) {
			complete(undefined, error)
		}
	}
}
