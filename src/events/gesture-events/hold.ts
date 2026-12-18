import type {GestureEventsOptions} from './config'
import {DOMProcessor} from './dom-processor'


export interface HoldEvents {

	/** When hold start on the touch screen and persist holding for a few time. */
	'hold:start': (e: TouchEvent) => void

	/** After hold started and touch ended. */
	'hold:end': (e: TouchEvent) => void
}


/** Native touch adapter for hold gestures. */
export class HoldEventProcessor extends DOMProcessor<HoldEvents> {

	constructor(el: EventTarget, options?: GestureEventsOptions) {
		super(el, 'hold', options)
	}
}
