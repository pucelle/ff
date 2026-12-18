import {Matrix, Point} from '../../math'
import type {GestureEventsOptions} from './config'
import {DOMProcessor} from './dom-processor'


export interface PinchZoomEvents {

	/** When begin to pinch zoom. */
	'pinch-zoom:start': (e: TouchEvent) => void

	/** When fingers moved and need to update transform. */
	'pinch-zoom:transform': (e: TouchEvent, transformOnScreenOrigin: DOMMatrix) => void

	/** After pinch zoom completed. */
	'pinch-zoom:end': (e: TouchEvent) => void
}


/** Native touch adapter for pinch-zoom gestures. */
export class PinchZoomProcessor extends DOMProcessor<PinchZoomEvents> {

	constructor(el: EventTarget, options?: GestureEventsOptions) {
		super(el, 'pinch-zoom', options)
	}
}


/** Map the original contact pair to its new midpoint and distance without rotating. */
export function makeNonRotationMatrixFromPoints(from: [DOMPoint, DOMPoint], to: [DOMPoint, DOMPoint]) {
	let m = Matrix.makeNonRotationMatrixFromPoints(
		[Point.from(from[0]), Point.from(from[1])],
		[Point.from(to[0]), Point.from(to[1])]
	)
	
	return new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f])
}
