import {EventFirer, DOMEvents} from 'lupos'
import {SIMULATED_EVENTS_CONFIG, SimulatedEventsOptions} from './config'
import {EventUtils} from '../../utils'
import {Coord, BoxOffsetKey} from '../../math'


export interface SlideEvents {

	/** After sliding enough pixels at a direction on a touch screen. */
	'slide': (e: TouchEvent, direction: BoxOffsetKey, start: Coord) => void

	/** After began sliding and before sliding end. */
	'slide:translate': (e: TouchEvent, moves: Coord) => void
}


export class SlideEventProcessor extends EventFirer<SlideEvents> {

	private el: EventTarget
	private options: SimulatedEventsOptions
	private latestStartEvent: TouchEvent | null = null

	constructor(el: EventTarget, options: SimulatedEventsOptions = {}) {
		super()

		this.el = el
		this.options = options
		DOMEvents.on(el, 'touchstart', this.onTouchStart, this, {capture: true})
	}

	private get inTouching(): boolean {
		return !!this.latestStartEvent
	}

	private onTouchStart(e: TouchEvent) {
		if (e.touches.length !== 1) {
			if (this.inTouching) {
				this.onTouchCancel(e)
			}
			return
		}

		if (this.options.prevent) {
			e.preventDefault()
		}

		if (this.options.stop) {
			e.stopPropagation()
		}

		this.latestStartEvent = e

		DOMEvents.on(this.el, 'touchmove', this.onTouchMove, this)
		DOMEvents.on(this.el, 'touchend', this.onTouchEnd, this)
		DOMEvents.on(this.el, 'touchcancel', this.onTouchCancel, this)
	}

	private onTouchMove(e: TouchEvent) {
		let startP = EventUtils.getClientPosition(this.latestStartEvent!)!
		let endP = EventUtils.getClientPosition(e)!

		let moves: Coord = {
			x: endP.x - startP.x,
			y: endP.y - startP.y,
		}

		this.fire('slide:translate', e, moves)
	}

	private onTouchEnd(e: TouchEvent) {
		let duration = e.timeStamp - this.latestStartEvent!.timeStamp
		let startP = EventUtils.getClientPosition(this.latestStartEvent!)!
		let endP = EventUtils.getClientPosition(e)!

		let moves: Coord = {
			x: endP.x - startP.x,
			y: endP.y - startP.y,
		}

		let movesLength = Math.sqrt(moves.x ** 2 + moves.y ** 2)
		let direction = this.getSlideDirection(moves)
		let maximumSlideDuration = this.options.maximumSlideDuration ?? SIMULATED_EVENTS_CONFIG.maximumSlideDuration
		let minimumSlideDistance = this.options.minimumSlideDistance ?? SIMULATED_EVENTS_CONFIG.minimumSlideDistance

		this.fire('slide:translate', e, {x: 0, y: 0})

		if (duration <= maximumSlideDuration
			&& movesLength >= minimumSlideDistance
			&& direction
		) {
			this.fire('slide', e, direction, {x: startP.x, y: startP.y})
		}
		this.endTouching()
	}

	/** Get slide direction. */
	private getSlideDirection(moves: Coord): BoxOffsetKey | null {
		let direction = straightFromVector(moves)
		if (direction === null) {
			return null
		}

		let v = directionToVector(direction)
		let minimumSlideAngle = this.options.minimumSlideAngle ?? SIMULATED_EVENTS_CONFIG.minimumSlideAngle

		// Angle must lower than configured angle.
		// Dot of `v` and `moves` normalized should lower than cos value of minimum
		let correctAngle = (v.x * moves.x + v.y * moves.y) / Math.sqrt(moves.x ** 2 + moves.y ** 2)
			> Math.cos(minimumSlideAngle / 180 * Math.PI)

		return correctAngle ? direction : null
	}

	/** Clear an interrupted gesture and reset any drag translation. */
	private onTouchCancel(e: TouchEvent) {
		this.endTouching()
		this.fire('slide:translate', e, {x: 0, y: 0})
	}

	private endTouching() {
		this.latestStartEvent = null
		DOMEvents.off(this.el, 'touchmove', this.onTouchMove, this)
		DOMEvents.off(this.el, 'touchend', this.onTouchEnd, this)
		DOMEvents.off(this.el, 'touchcancel', this.onTouchCancel, this)
	}

	remove() {
		if (this.inTouching) {
			this.endTouching()
		}

		DOMEvents.off(this.el, 'touchstart', this.onTouchStart, this, true)
	}
}


/** Make a straight direction from a vector, choose dominate direction when it's oblique. */
function straightFromVector(v: Coord): BoxOffsetKey | null {
	let {x, y} = v
	let absX = Math.abs(v.x)
	let absY = Math.abs(v.y)

	if (x < 0 && absX >= absY) {
		return 'left'
	}
	else if (x > 0 && absX >= absY) {
		return 'right'
	}
	else if (y < 0 && absX <= absY) {
		return 'top'
	}
	else if (y > 0 && absX <= absY) {
		return 'bottom'
	}
	else {
		return null
	}
}

function directionToVector(d: BoxOffsetKey) {
	if (d === 'left') {
		return {x: -1, y: 0}
	}
	else if (d === 'right') {
		return {x: 1, y: 0}
	}
	else if (d === 'top') {
		return {x: 0, y: -1}
	}
	else {
		return {x: 0, y: 1}
	}
}
