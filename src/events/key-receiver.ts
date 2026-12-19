import {EventFirer} from 'lupos'
import {ShortcutKeys} from './shortcut-keys'


/** Editing events that bubble to the host's document. */
const INPUTS = [
	'keydown', 'keyup', 'keypress',
	'compositionstart', 'compositionupdate', 'compositionend',
	'copy', 'cut', 'paste',
] as const


/** Preserve native event payloads, cancellation and clipboard data. */
export type KeyReceiverEvents = {
	[K in typeof INPUTS[number] | 'focus' | 'blur']: (event: HTMLElementEventMap[K]) => void
}


/** Routing for a host and any related editors outside its DOM subtree. */
export interface KeyReceiverOptions {

	/** 
	 * all: Accept all inputs.
	 * focus: only when event from owned targets.
	 * non-outer-input: everything except host outside input editors.
	 * none: totally not trigger.
	 */
	triggerMode?: 'all' | 'focus' | 'non-outer-input' | 'none'

	/** Include related targets such as a floating editor in the host's scope. */
	owns?: (target: Element) => boolean
}


/** Route native keyboard, composition and clipboard events for one editing surface. */
export class KeyReceiver extends EventFirer<KeyReceiverEvents> {

	/** Host whose document supplies input. */
	readonly host: HTMLElement | SVGElement

	/** Change routing without reconnecting listeners. */
	triggerMode: NonNullable<KeyReceiverOptions['triggerMode']>

	/** Disable native shortcut dispatch while keeping manual triggers available. */
	shortcutsEnabled = true

	/** Created only when the application requests shortcut bindings. */
	private _shortcuts?: ShortcutKeys

	/** Additional application-owned targets. */
	private owns?: KeyReceiverOptions['owns']

	/** Track the connected document even if the host moves to another one. */
	private connected?: Document

	constructor(host: HTMLElement | SVGElement, options: KeyReceiverOptions = {}) {
		super()

		this.host = host
		this.triggerMode = options.triggerMode ?? 'non-outer-input'
		this.owns = options.owns
	}

	/** Bindings persist across disconnects and run before ordinary keydown listeners. */
	get shortcuts(): ShortcutKeys {
		return this._shortcuts ??= new ShortcutKeys()
	}

	/** Start receiving events or follow the host to its new document. */
	connect() {
		let doc = this.host.ownerDocument
		if (this.connected === doc) {
			return
		}

		if (this.connected) {
			this.disconnect()
		}

		this.connected = doc

		for (let type of INPUTS) {
			doc.addEventListener(type, this.receive)
		}

		this.host.addEventListener('focus', this.receive)
		this.host.addEventListener('blur', this.receive)
	}

	/** Stop native delivery while preserving application subscriptions. */
	disconnect() {
		if (!this.connected) {
			return
		}

		for (let type of INPUTS) {
			this.connected.removeEventListener(type, this.receive)
		}

		this.host.removeEventListener('focus', this.receive)
		this.host.removeEventListener('blur', this.receive)
		this.connected = undefined
	}

	/** Release native subscriptions and application handlers without allocating shortcuts. */
	dispose() {
		this.disconnect()
		this._shortcuts?.clear()
		this.removeAllListeners()
	}

	/** Focus changes are always reported so controls can release held keys. */
	private receive = (event: Event) => {
		let target = event.composedPath()[0] as Node | undefined
		let element = target?.nodeType === 1 ? target as Element : target?.parentElement

		if (event.type === 'focus' || event.type === 'blur' || this.canTriggerAt(element)) {
			if (event.type === 'keydown' && this.shortcutsEnabled) {
				this._shortcuts?.handle(event as KeyboardEvent)
			}
			
			this.fire(event.type as keyof KeyReceiverEvents, event as never)
		}
	}

	/** Test the active element by default, including descendants of editable elements. */
	canTriggerAt(target: Element | null = this.host.ownerDocument.activeElement): boolean {
		if (this.triggerMode === 'none') {
			return false
		}

		if (this.triggerMode === 'all') {
			return true
		}

		if (target && (this.host.contains(target) || this.owns?.(target))) {
			return true
		}

		return this.triggerMode === 'non-outer-input'
			&& !target?.closest('input, textarea, select, [contenteditable]:not([contenteditable=false])')
	}
}
