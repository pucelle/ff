import {DOMEvents, EventFirer} from 'lupos'
import type {GestureEventsOptions} from './config'
import {type Group, Recognizer} from './recognizer'


/** Adapt native touch streams to the same recognizer used by Paint. */
export class DOMProcessor<E> extends EventFirer<E> {

	/** Touch events stay targeted at the original element for the entire contact. */
	private el: EventTarget
	private recognizer: Recognizer<TouchEvent>
	private options: GestureEventsOptions

	/** Release a cached processor when its last once handler runs. */
	onEmpty?: () => void

	constructor(el: EventTarget, group: Group, options: GestureEventsOptions = {}) {
		super()
		this.el = el
		this.options = {...options}
		this.recognizer = new Recognizer(group, this.options, (name, event, ...args) => {
			if (name === 'hold:end' || this.options.prevent) {
				event.preventDefault()
			}
			if (name === 'hold:end' || this.options.stop) {
				event.stopPropagation()
			}

			try {
				let emitter: EventFirer<any> = this
				emitter.fire(name, event, ...args)
			}
			finally {
				if (!this.hasListeners()) {
					this.onEmpty?.()
				}
			}
		})

		for (let type of INPUTS) {
			DOMEvents.on(el, type, this.receive, this, {passive: false})
		}
	}

	/** Route only contacts which began on this element or a descendant. */
	private receive(event: TouchEvent) {
		if (event.type === 'touchstart') {
			if (this.options.self && event.target !== this.el) {
				return
			}

			if (this.options.prevent) {
				event.preventDefault()
			}

			if (this.options.stop) {
				event.stopPropagation()
			}
		}

		let touches = event.changedTouches
		for (let i = 0; i < touches.length; i++) {
			this.recognizer.feed(event.type, event, touches[i], event.timeStamp, touches)
		}
	}

	/** End the current contact sequence without removing subscriptions. */
	cancel() {
		this.recognizer.reset()
	}

	/** Release native listeners and any pending hold timer. */
	remove() {
		this.cancel()
		
		for (let type of INPUTS) {
			DOMEvents.off(this.el, type, this.receive, this)
		}
	}
}


/** A cancellation never counts as a successful release. */
const INPUTS = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const
