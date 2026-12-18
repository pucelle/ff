import type {GestureEventsOptions} from './config'
import {DOMProcessor} from './dom-processor'


export interface TapEvents {

	/** 
	 * After a quick tap on touch screen.
	 * Note `tap` event will be triggered frequently when doing Apple Pencil writing,
	 * would suggest uses only `mousedown` in this case.
	 * 
	 * Otherwise you should not register both tap and mousedown / click with the same listener,
	 * Except you remember to call `endEvent.preventDefault()` to prevent following mousedown / click event.
	 */
	'tap': (endEvent: TouchEvent) => void
}


/** Native touch adapter for tap gestures. */
export class TapEventProcessor extends DOMProcessor<TapEvents> {

	constructor(el: EventTarget, options?: GestureEventsOptions) {
		super(el, 'tap', options)
	}
}
