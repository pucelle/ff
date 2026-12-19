// @vitest-environment happy-dom

import {afterEach, beforeEach, expect, test, vi} from 'vitest'
import {KeyReceiver, ShortcutKeys} from '../../src/events'


/** Each test owns its native subscriptions. */
let host: HTMLDivElement
let receiver: KeyReceiver


beforeEach(() => {
	host = document.createElement('div')
	receiver = new KeyReceiver(host)
})


afterEach(() => {
	receiver.disconnect()
	document.body.replaceChildren()
})


test('routes all editing channels once and preserves native cancellation', () => {
	document.body.append(host)
	receiver.connect()
	receiver.connect()
	for (let type of [
		'keydown', 'keyup', 'keypress', 'compositionstart', 'compositionupdate',
		'compositionend', 'copy', 'cut', 'paste', 'focus', 'blur',
	] as const) {
		let callback = vi.fn((event: Event) => event.preventDefault())
		receiver.on(type, callback)
		let event = new Event(type, {bubbles: true, cancelable: true})
		host.dispatchEvent(event)
		expect(callback).toHaveBeenCalledExactlyOnceWith(event)
		expect(event.defaultPrevented).toBe(true)
	}

	receiver.disconnect()
	receiver.disconnect()
	let callback = vi.fn()
	receiver.on('copy', callback)
	host.dispatchEvent(new Event('copy', {bubbles: true}))
	expect(callback).not.toHaveBeenCalled()
	receiver.connect()
	host.dispatchEvent(new Event('copy', {bubbles: true}))
	expect(callback).toHaveBeenCalledOnce()
})


test('distinguishes owned editors, unrelated inputs and document shortcuts', () => {
	let local = document.createElement('input')
	let external = document.createElement('textarea')
	let related = document.createElement('input')
	let editor = document.createElement('div')
	let child = document.createElement('span')
	editor.setAttribute('contenteditable', 'true')
	editor.append(child)
	host.append(local)
	document.body.append(host, external, editor, related)
	let keys = new KeyReceiver(host, {owns: target => target === related})

	expect(keys.canTriggerAt(document.body)).toBe(true)
	expect(keys.canTriggerAt(local)).toBe(true)
	expect(keys.canTriggerAt(related)).toBe(true)
	expect(keys.canTriggerAt(child)).toBe(false)
	external.focus()
	expect(keys.canTriggerAt()).toBe(false)
	keys.triggerMode = 'focus'
	expect(keys.canTriggerAt(document.body)).toBe(false)
	expect(keys.canTriggerAt(local)).toBe(true)
	expect(keys.canTriggerAt(related)).toBe(true)
	keys.triggerMode = 'all'
	expect(keys.canTriggerAt(child)).toBe(true)
	keys.triggerMode = 'none'
	expect(keys.canTriggerAt(host)).toBe(false)
})


test('native delivery and disposal leave unused shortcuts unallocated', () => {
	document.body.append(host)
	let getter = vi.spyOn(receiver, 'shortcuts', 'get')
	receiver.connect()
	host.dispatchEvent(new KeyboardEvent('keydown', {key: 'a', bubbles: true}))
	receiver.dispose()
	expect(getter).not.toHaveBeenCalled()
	expect(receiver).not.toHaveProperty('_shortcuts', expect.any(ShortcutKeys))
})


test('shortcuts run before earlier keydown listeners and preserve native cancellation', () => {
	document.body.append(host)
	receiver.connect()
	let order: string[] = []
	receiver.on('keydown', event => order.push(event.defaultPrevented ? 'prevented' : 'allowed'))
	let keys = receiver.shortcuts
	expect(receiver.shortcuts).toBe(keys)
	keys.add('Escape', () => { order.push('shortcut') })
	keys.add('A', () => false)

	for (let key of ['Escape', 'a']) {
		host.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}))
	}
	expect(order).toEqual(['shortcut', 'prevented', 'allowed'])
})


test('skips shortcuts during composition, after cancellation and outside the receiver scope', () => {
	document.body.append(host)
	let handler = vi.fn()
	let keydown = vi.fn()
	receiver.shortcuts.add('A', handler)
	receiver.on('keydown', keydown)
	receiver.connect()

	let event = new KeyboardEvent('keydown', {key: 'a', bubbles: true, cancelable: true})
	event.preventDefault()
	host.dispatchEvent(event)
	host.dispatchEvent(new KeyboardEvent('keydown', {key: 'a', bubbles: true, isComposing: true}))
	host.dispatchEvent(new KeyboardEvent('keyup', {key: 'a', bubbles: true}))
	receiver.triggerMode = 'none'
	host.dispatchEvent(new KeyboardEvent('keydown', {key: 'a', bubbles: true}))
	expect(handler).not.toHaveBeenCalled()
	expect(keydown).toHaveBeenCalledTimes(2)
})


test('suspends native shortcuts, preserves manual bindings and clears them on disposal', () => {
	document.body.append(host)
	let keys = receiver.shortcuts
	let handler = vi.fn()
	let listener = vi.fn()
	keys.add('Escape', handler)
	receiver.on('keydown', listener)
	let send = () => host.dispatchEvent(new KeyboardEvent('keydown', {
		key: 'Escape', bubbles: true, cancelable: true,
	}))

	receiver.connect()
	receiver.shortcutsEnabled = false
	expect(send()).toBe(true)
	expect(keys.trigger('Escape')).toBe(true)
	receiver.shortcutsEnabled = true
	receiver.disconnect()
	expect(send()).toBe(true)
	receiver.connect()
	receiver.connect()
	expect(send()).toBe(false)
	expect(handler).toHaveBeenCalledTimes(2)
	expect(listener).toHaveBeenCalledTimes(2)

	receiver.dispose()
	expect(keys.trigger('Escape')).toBe(false)
	expect(receiver.hasListeners()).toBe(false)
})
