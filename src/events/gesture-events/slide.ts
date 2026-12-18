import type {Coord, BoxOffsetKey} from '../../math'
import type {GestureEventsOptions} from './config'
import {DOMProcessor} from './dom-processor'


export interface SlideEvents {

	/** After sliding enough pixels at a direction on a touch screen. */
	'slide': (e: TouchEvent, direction: BoxOffsetKey, start: Coord) => void

	/** After began sliding and before sliding end. */
	'slide:translate': (e: TouchEvent, moves: Coord) => void
}


/** Native touch adapter for slide gestures. */
export class SlideEventProcessor extends DOMProcessor<SlideEvents> {

	constructor(el: EventTarget, options?: GestureEventsOptions) {
		super(el, 'slide', options)
	}
}
