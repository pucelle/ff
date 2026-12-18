import type {GestureEventsOptions} from './config'
import {DOMProcessor} from './dom-processor'


export interface PinchTransformEvents {

	/** When begin to pinch transform. */
	'pinch-transform:start': (e: TouchEvent) => void

	/** When fingers moved and need to update transform. */
	'pinch-transform:transform': (e: TouchEvent, transformOnScreenOrigin: DOMMatrix) => void

	/** After pinch transform completed. */
	'pinch-transform:end': (e: TouchEvent) => void
}


/** Native touch adapter for pinch-transform gestures. */
export class PinchTransformProcessor extends DOMProcessor<PinchTransformEvents> {

	constructor(el: EventTarget, options?: GestureEventsOptions) {
		super(el, 'pinch-transform', options)
	}
}
