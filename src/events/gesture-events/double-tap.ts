import type {GestureEventsOptions} from './config'
import {DOMProcessor} from './dom-processor'


export interface DoubleTapEvents {

	/** 
	 * After double tapping on touch screen.
	 * double tap event has no conflict with `dblclick`,
	 * normally they wouldn't be triggered both.
	 */
	'double-tap': (e: TouchEvent) => void
}


/** Native touch adapter for double-tap gestures. */
export class DoubleTapEventProcessor extends DOMProcessor<DoubleTapEvents> {

	constructor(el: EventTarget, options?: GestureEventsOptions) {
		super(el, 'double-tap', options)
	}
}
