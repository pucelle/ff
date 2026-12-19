// @vitest-environment happy-dom

import {expect, test, vi} from 'vitest'
import {ShortcutKeys} from '../../src/events'


test('exclusive shortcuts restore previous bindings and preserve native input', () => {
	let keys = new ShortcutKeys()
	let normal = vi.fn()
	let temporary = vi.fn()
	let release = keys.addExclusive('Escape', temporary)
	let event = new KeyboardEvent('keydown', {key: 'Escape', cancelable: true})
	expect(keys.handle(event)).toBe(true)
	expect(event.defaultPrevented).toBe(true)
	expect(temporary).toHaveBeenCalledWith(event)
	keys.add('Escape', normal)
	let nested = keys.addExclusive('Escape', () => false)
	expect(keys.trigger('Escape')).toBe(false)
	nested()
	keys.trigger('Escape')
	expect(normal).not.toHaveBeenCalled()
	release()
	keys.trigger('Escape')
	expect(normal).toHaveBeenCalledTimes(1)
	keys.clear()
	expect(keys.trigger('Escape')).toBe(false)
})


test('native and synthetic keys share combinations and skip IME input', () => {
	let keys = new ShortcutKeys()
	let save = vi.fn()
	keys.add('Ctrl+S', save)
	for (let isComposing of [true, false]) {
		keys.handle(new KeyboardEvent('keydown', {key: 's', ctrlKey: true, isComposing}))
	}
	expect(save).toHaveBeenCalledTimes(1)
})


test('deletes scoped handlers and exposes the previous exclusive registration', () => {
	let keys = new ShortcutKeys()
	let handler = vi.fn()
	let regular = {}
	let first = {}
	let second = {}
	keys.add(['Delete', 'Backspace'], handler, regular)
	keys.addExclusive('Delete', handler, first)
	keys.addExclusive('Delete', handler, second)
	keys.delete('Delete', handler, second)
	keys.trigger('Delete')
	expect(handler.mock.contexts[0]).toBe(first)
	keys.delete('Delete', handler, first)
	keys.trigger('Delete')
	expect(handler.mock.contexts[1]).toBe(regular)
	keys.delete(['Delete', 'Backspace'], handler, regular)
	expect(keys.trigger('Delete')).toBe(false)
	expect(keys.trigger('Backspace')).toBe(false)
})
