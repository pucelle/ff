import {Direction, Matrix, Point, Vector} from '../../math'
import {GESTURE_EVENTS_CONFIG, type GestureEventsOptions} from './config'
import type {EventType} from './gesture-events'


/** Events belonging to a single sequence of contacts. */
export const GROUPS = {
	tap: ['tap'],
	'double-tap': ['double-tap'],
	hold: ['hold:start', 'hold:end'],
	slide: ['slide', 'slide:translate'],
	'pinch-zoom': ['pinch-zoom:start', 'pinch-zoom:transform', 'pinch-zoom:end'],
	'pinch-transform': ['pinch-transform:start', 'pinch-transform:transform', 'pinch-transform:end'],
} as const satisfies Record<string, readonly EventType[]>


/** Each family recognizes its own sequence with its own thresholds. */
export type Group = keyof typeof GROUPS

/** The original DOM event or its logical equivalent, followed by the gesture payload. */
type Emit<E> = (type: EventType, event: E, ...args: any[]) => void


/** Recognize one gesture family from the contacts routed to a single receiver. */
export class Recognizer<E> {

	/** Gesture family and registration settings. */
	readonly group: Group
	private options: GestureEventsOptions
	private emit: Emit<E>

	/** Insertion order preserves finger identity when a browser reorders touches. */
	private points = new Map<number, Point>()
	private pair?: [Point, Point]

	/** Origin and clock for a single finger sequence. */
	private start?: Point
	private startedAt = 0
	private held = false
	private previous?: {point: Point, time: number}
	private timer?: ReturnType<typeof setTimeout>

	constructor(group: Group, options: GestureEventsOptions, emit: Emit<E>) {
		this.group = group
		this.options = options
		this.emit = emit
	}

	/** Feed each changed contact once, using client pixels for distances and transforms. */
	feed(type: string, event: E, touch: Touch, time: number, changed?: TouchList) {
		let id = touch.identifier
		let starting = type === 'touchstart'
		let ending = type === 'touchend' || type === 'touchcancel'

		if (!starting && !this.points.has(id)) {
			return
		}

		let point = new Point(touch.clientX, touch.clientY)

		if (ending) {
			this.points.delete(id)
		}
		else {
			this.points.set(id, point)
		}

		if (this.group === 'pinch-transform' || this.group === 'pinch-zoom') {
			// A single move can update both fingers. Publish only the final pair.
			if (type !== 'touchmove' || !changed || changed.length < 2 || this.isLastMove(id, changed)) {
				this.pinch(type, event)
			}
		}
		else if (type === 'touchcancel' || this.points.size > 1) {
			this.cancel(event)
		}
		else if (starting) {
			this.begin(event, point, time)
		}
		else if (this.start) {
			this.advance(event, point, time, ending)
		}
	}

	/** Release timers and contact history without synthesizing input on disconnect. */
	reset() {
		this.points.clear()
		this.pair = undefined
		this.previous = undefined
		this.clearStart()
	}

	/** Forget the current finger while preserving the first completed tap. */
	private clearStart() {
		clearTimeout(this.timer)
		this.timer = undefined
		this.start = undefined
		this.held = false
	}

	/** Cancel a drag preview or a pending tap without committing the action. */
	private cancel(event: E) {
		let translate = this.start && this.group === 'slide'
		this.clearStart()
		this.previous = undefined

		if (translate) {
			this.emit('slide:translate', event, {x: 0, y: 0})
		}
	}

	/** A hold starts only while the original contact is still active. */
	private begin(event: E, point: Point, time: number) {
		this.clearStart()
		this.start = point
		this.startedAt = time

		if (this.group === 'hold') {
			this.timer = setTimeout(() => {
				this.held = true
				this.emit('hold:start', event)
			}, this.options.becomeHoldAfterDuration ?? GESTURE_EVENTS_CONFIG.becomeHoldAfterDuration)
		}
	}

	/** Movement beyond the tolerance disqualifies a tap even if the finger returns. */
	private advance(event: E, point: Point, time: number, ending: boolean) {
		let start = this.start!
		let duration = time - this.startedAt
		let distance = this.options.maximumMovelessDistance ?? GESTURE_EVENTS_CONFIG.maximumMovelessDistance

		if (this.group === 'slide') {
			this.slide(event, start, point, duration, ending)
		}
		else if (!this.held && start.distanceTo(point) > distance) {
			this.cancel(event)
		}
		else if (ending) {
			let held = this.held
			this.clearStart()

			if (held) {
				this.emit('hold:end', event)
			}
			else if (duration >= (this.options.becomeHoldAfterDuration ?? GESTURE_EVENTS_CONFIG.becomeHoldAfterDuration)) {
				this.previous = undefined
			}
			else if (this.group === 'tap') {
				this.emit('tap', event)
			}
			else if (this.group === 'double-tap') {
				let previous = this.previous
				let interval = this.options.maximumDoubleTapDuration ?? GESTURE_EVENTS_CONFIG.maximumDoubleTapDuration

				if (previous && time - previous.time <= interval && previous.point.distanceTo(start) <= distance) {
					this.previous = undefined
					this.emit('double-tap', event)
				}
				else {
					this.previous = {point: start, time: this.startedAt}
				}
			}
		}
	}

	/** Reset the preview before publishing a completed directional slide. */
	private slide(event: E, start: Point, point: Point, duration: number, ending: boolean) {
		let delta = Vector.fromDiff(point, start)
		if (!ending) {
			this.emit('slide:translate', event, {x: delta.x, y: delta.y})
			return
		}

		this.clearStart()
		this.emit('slide:translate', event, {x: 0, y: 0})

		let length = delta.getLength()
		let angle = this.options.minimumSlideAngle ?? GESTURE_EVENTS_CONFIG.minimumSlideAngle

		let direction = Direction.straightFromVector(delta).toBoxOffsetKey()
		if (direction && duration <= (this.options.maximumSlideDuration ?? GESTURE_EVENTS_CONFIG.maximumSlideDuration)
			&& length >= (this.options.minimumSlideDistance ?? GESTURE_EVENTS_CONFIG.minimumSlideDistance)
			&& Math.max(Math.abs(delta.x), Math.abs(delta.y)) > length * Math.cos(angle * Math.PI / 180)
		) {
			this.emit('slide', event, direction, {x: start.x, y: start.y})
		}
	}

	/** Ignore fingers routed to another target or another renderer. */
	private isLastMove(id: number, changed: TouchList) {
		for (let i = changed.length - 1; i >= 0; i--) {
			if (this.points.has(changed[i].identifier)) {
				return id === changed[i].identifier
			}
		}

		return false
	}

	/** Establish the initial pair on the second start, before the first move. */
	private pinch(type: string, event: E) {
		let prefix = this.group as 'pinch-transform' | 'pinch-zoom'

		if (type === 'touchcancel') {
			this.pair = undefined
		}
		else if (this.points.size !== 2) {
			if (this.pair) {
				this.pair = undefined
				this.emit(`${prefix}:end`, event)
			}
		}
		else {
			let points = [...this.points.values()] as [Point, Point]
			
			if (!this.pair) {
				if (type === 'touchstart' && points[0].distanceTo(points[1]) > 0) {
					this.pair = points
					this.emit(`${prefix}:start`, event)
				}
			}
			else if (type === 'touchmove') {
				let m = prefix === 'pinch-zoom'
					? Matrix.makeNonRotationMatrixFromPoints(this.pair, points)
					: Matrix.makeNonSkewMatrixFromPoints(this.pair, points)

				this.emit(`${prefix}:transform`, event, new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]))
			}
		}
	}
}
