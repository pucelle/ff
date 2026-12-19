import {EventKeys} from 'lupos'


/** Key combinations recognized by the shared DOM event helpers. */
export type ShortcutKey = EventKeys.ShortcutKey

/** Return false to allow the native action. Manual triggers have no native event. */
export type ShortcutHandler = (event?: KeyboardEvent) => boolean | void


/** Keep the original callback and scope for explicit removal. */
interface ShortcutRegistration {
	/** Registered callback. */
	handler: ShortcutHandler

	/** Receiver for method calls. */
	scope: unknown

	/** Whether to shadow earlier registrations. */
	exclusive: boolean
}


/** 
 * Scoped shortcuts with temporary exclusive overrides.
 * Note it only do keys binding, not handle user input shortcut keys.
 * You may use `KeyReceiver.shortcuts` normally instead.
 */
export class ShortcutKeys {

	/** Last exclusive registration wins until its disposer runs. */
	private handlers = new Map<ShortcutKey, ShortcutRegistration[]>()

	/** Bind one or several key combinations. */
	add(keys: ShortcutKey | ShortcutKey[], handler: ShortcutHandler, scope?: unknown) {
		return this.bind(keys, handler, scope, false)
	}

	/** Temporarily shadow all previous registrations. */
	addExclusive(keys: ShortcutKey | ShortcutKey[], handler: ShortcutHandler, scope?: unknown) {
		return this.bind(keys, handler, scope, true)
	}

	/** Each disposer releases only its own registrations. */
	private bind(keys: ShortcutKey | ShortcutKey[], handler: ShortcutHandler, scope: unknown, exclusive: boolean) {
		let entry = {handler, scope, exclusive}
		let names = new Set(Array.isArray(keys) ? keys : [keys])

		for (let key of names) {
			let list = this.handlers.get(key) ?? []
			list.push(entry)
			this.handlers.set(key, list)
		}

		return () => this.remove(names, item => item === entry)
	}

	/** Remove registrations for a callback, optionally limited to one scope. */
	delete(keys: ShortcutKey | ShortcutKey[], handler: ShortcutHandler, scope?: unknown) {
		this.remove(Array.isArray(keys) ? keys : [keys], item =>
			item.handler === handler && (scope === undefined || item.scope === scope)
		)
	}

	/** Drop empty lists after explicit removal or a registration disposer. */
	private remove(keys: Iterable<ShortcutKey>, matches: (entry: ShortcutRegistration) => boolean) {
		for (let key of keys) {
			let list = this.handlers.get(key)?.filter(item => !matches(item))
			if (list?.length) {
				this.handlers.set(key, list)
			}
			else {
				this.handlers.delete(key)
			}
		}
	}

	/** Dispatch a real key event, respecting IME and previous handlers. */
	handle(event: KeyboardEvent) {
		if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
			return false
		}

		let name = event.key

		let key = event.which ? EventKeys.getShortcutKey(event)
			: (EventKeys.getControlKeyCode(event) + name.charAt(0).toUpperCase() + name.slice(1)) as ShortcutKey

		if (this.trigger(key, event)) {
			event.preventDefault()
			return true
		}

		return false
	}

	/** Dispatch by name without constructing a synthetic keyboard event. */
	trigger(key: ShortcutKey, event?: KeyboardEvent) {
		let list = this.handlers.get(key)
		if (!list) {
			return false
		}

		let exclusive = list.findLast(item => item.exclusive)
		let handled = false

		for (let entry of exclusive ? [exclusive] : list.slice()) {
			if (entry.handler.call(entry.scope, event) !== false) {
				handled = true
			}
		}

		return handled
	}

	/** Release all registered handlers. */
	clear() {
		this.handlers.clear()
	}
}
