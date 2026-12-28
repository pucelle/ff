import {ObjectUtils} from '../../utils'
import type {DoubleTapEvents, HoldEvents, PinchTransformEvents, TapEvents, PinchZoomEvents, SlideEvents} from '.'
import {GESTURE_EVENTS_CONFIG, GestureEventsOptions} from './config'
import {DOMProcessor} from './dom-processor'
import {GROUPS, type Group} from './recognizer'


/** Gesture events and types. */
export type Events = HoldEvents & DoubleTapEvents & PinchTransformEvents & PinchZoomEvents & TapEvents & SlideEvents
export type EventType = keyof Events & string
export type Options = GestureEventsOptions


/** Default gesture event configurations. */
export const DEFAULT = GESTURE_EVENTS_CONFIG


/** Replace the first argument without changing direction, translation or matrix parameters. */
export type EventsFor<E> = {
	[K in EventType]: Events[K] extends (event: TouchEvent, ...args: infer A) => void
		? (event: E, ...args: A) => void : never
}


/** A target shares recognition only between listeners with equivalent thresholds. */
const PROCESSORS = new WeakMap<EventTarget, Set<Registration>>()


/** Retain the original options independently of subsequent caller mutations. */
interface Registration {
	group: Group
	options: Options
	processor: DOMProcessor<any>
}


/** Check the complete name, including the phase of a multi-event gesture. */
export function hasType(type: string): type is EventType {
	return TYPES.has(type)
}


/** Complete event names, excluding arbitrary suffixes such as hold:other. */
const TYPES = new Set<string>(Object.values(GROUPS).flat())


/** Get the recognizer family shared by different phases of a gesture. */
export function groupOf(type: EventType): Group {
	return type.split(':', 1)[0] as Group
}


/** Bind a gesture listener with its own receiver and thresholds. */
export function on<T extends EventType>(el: EventTarget, type: T, handler: Events[T], scope: any = null, options?: Options) {
	getProcessor(type, el, options).on(type, handler, scope)
}


/** Remove the listener before its first invocation. */
export function once<T extends EventType>(el: EventTarget, type: T, handler: Events[T], scope: any = null, options?: Options) {
	getProcessor(type, el, options).once(type, handler, scope)
}


/** Cancel all contacts, pending holds and tap history when a target leaves its tree. */
export function cancel(el: EventTarget) {
	let entries = PROCESSORS.get(el)
	if (entries) {
		for (let {processor} of entries) {
			processor.cancel()
		}
	}
}


/** Removing an absent registration must not allocate a recognizer. */
export function off<T extends EventType>(el: EventTarget, type: T, handler: Events[T], scope: any = null) {
	let entries = PROCESSORS.get(el)
	if (!entries) {
		return
	}

	for (let {processor} of entries) {
		processor.off(type, handler, scope)
		if (!processor.hasListeners()) {
			processor.onEmpty?.()
		}
	}
}


/** Share one native processor for all phases with the same options. */
function getProcessor(type: EventType, el: EventTarget, options: Options = {}) {
	let group = groupOf(type)
	let entries = PROCESSORS.get(el)

	if (!entries) {
		PROCESSORS.set(el, entries = new Set())
	}

	for (let entry of entries) {
		if (entry.group === group && ObjectUtils.deepEqual(entry.options, options, 1)) {
			return entry.processor
		}
	}

	let processor = new DOMProcessor<any>(el, group, options)
	let entry = {group, processor, options: {...options}}

	entries.add(entry)
	
	processor.onEmpty = () => {
		processor.remove()
		entries.delete(entry)
	}

	return processor
}
