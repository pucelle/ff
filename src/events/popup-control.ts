import {DOMEvents} from 'lupos'
import {Timeout} from '../tools'
import * as PopupStacker from './popup-stacker'


/** Options for popup control. */
export interface PopupControlOptions {

	/** 
	 * If mouse leaves all the elements and doesn't enter again during a duration
	 * which is specified by this `delay` milliseconds, then calls callback.
	 * Default value is `200`.
	 */
	delay?: number

	/** 
	 * When already knows that mouse is inside any of current elements, set this to `true`.
	 * E.g., when need to show popup immediately, only need to hide popup after mouse leave.
	 */
	mouseIn?: boolean
}


/**
 * Calls `callback` after mouse leaves both elements
 * and all the popped-up contents for `ms` milliseconds.
 * It's useful to manage mouse leave event for menu & submenus.
 * Returns a cancel callback.
 */
export function on(trigger: Element, popup: Element, callback: () => void, options?: PopupControlOptions): () => void {
	let controller = new PopupController(trigger, popup, callback, options)
	return () => controller.cancel()
}


/**
 * Calls `callback` for only once after mouse leaves both elements,
 * and all the popped-up contents for `ms` milliseconds.
 * It's useful to manage mouse leave event for menu & submenus.
 * Returns a cancel callback.
 */
export function once(trigger: Element, popup: Element, callback: () => void, options?: PopupControlOptions): () => void {
	function wrappedCallback() {
		cancel()
		callback()
	}

	let cancel = on(trigger, popup, wrappedCallback, options)

	return cancel
}



/** Manages a `trigger -> popup` pair. */
class PopupController {

	/** Whether a hovering pointer is over the trigger or popup. */
	private pointerInside: boolean = false
		
	/** Trigger element. */
	readonly trigger: Element

	/** Popup element. */
	readonly content: Element

	/** `callback` after mouse leaves all of `els`. */
	private callback: () => void

	/** Timeout to countdown time delay for calling `callback` */
	private timeout: Timeout

	constructor(trigger: Element, content: Element, callback: () => void, options: PopupControlOptions = {}) {
		this.trigger = trigger
		this.content = content
		this.callback = callback

		let delay = options.delay ?? 200
		this.timeout = new Timeout(this.onTimeout.bind(this), delay)

		if (options.mouseIn) {
			this.onPointerEnter()
		}

		for (let el of [trigger, content]) {
			DOMEvents.on(el, 'pointerenter', this.onPointerEnter, this)
			DOMEvents.on(el, 'pointerleave', this.onPointerLeave, this)
		}

		// Layout changes can move the popup away without firing pointerleave.
		DOMEvents.on(document, 'pointermove', this.onPointerMove, this)
	}

	/** Cancels a pending hide when the pointer returns to either element. */
	private onPointerEnter(event?: PointerEvent) {
		if (event?.pointerType === 'touch') {
			return
		}

		this.pointerInside = true
		this.timeout.cancel()
		PopupStacker.onEnter(this.trigger, this.content)
	}

	/** Keeps the hover lock when moving directly between the trigger and popup. */
	private onPointerLeave(event: PointerEvent) {
		if (event.pointerType !== 'touch' && !this.contains(event.relatedTarget)) {
			this.leave()
		}
	}

	/** Detects a missed leave after the hovered element moves. */
	private onPointerMove(event: PointerEvent) {
		if (this.pointerInside && event.pointerType !== 'touch' && !this.contains(event.target)) {
			this.leave()
		}
	}

	/** Whether the pointer target belongs to this popup pair. */
	private contains(target: EventTarget | null): boolean {
		return this.trigger.contains(target as Node | null) || this.content.contains(target as Node | null)
	}

	/** Releases the lock before the next pointerenter checks for a reusable popup. */
	private leave() {
		this.pointerInside = false
		this.timeout.reset()
		PopupStacker.onLeave(this.trigger)
	}

	private onTimeout() {

		// Can't hide if event delivery still attaching at.
		if (PopupStacker.hasLocked(this.content)) {
			PopupStacker.listenDestroy(this.trigger, this.onDeliveryReleased.bind(this))
		}
		else {
			this.finish()
		}
	}

	/** After released delivering lock. */
	private onDeliveryReleased() {
		if (!this.pointerInside) {
			this.finish()
		}
	}

	/** Finish leave by calling leave callback. */
	finish() {
		PopupStacker.destroy(this.trigger)
		this.callback()
	}

	cancel() {
		this.timeout.cancel()

		for (let el of [this.trigger, this.content]) {
			DOMEvents.off(el, 'pointerenter', this.onPointerEnter, this)
			DOMEvents.off(el, 'pointerleave', this.onPointerLeave, this)
		}

		DOMEvents.off(document, 'pointermove', this.onPointerMove, this)
		PopupStacker.destroy(this.trigger)
	}
}
