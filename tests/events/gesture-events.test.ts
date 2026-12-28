// @vitest-environment happy-dom

import {afterEach, describe, expect, it, vi} from 'vitest'
import {GestureEvents} from '../../src/events'


/** Dispatch a contact without relying on a browser-specific Touch constructor. */
function touch(el: HTMLElement, type: string, x = 0, id = 1) {
	let event = new Event('touch' + type, {bubbles: true, cancelable: true})
	Object.assign(event, {changedTouches: [{identifier: id, clientX: x, clientY: 0}]})
	el.dispatchEvent(event)
	return event
}


afterEach(() => {
	vi.useRealTimers()
	vi.restoreAllMocks()
})


describe('GestureEvents', () => {
	it('recognizes exact names and emits one tap only for an eligible release', () => {
		expect(GestureEvents.hasType('slide:translate')).toBe(true)
		expect(GestureEvents.hasType('tap:other')).toBe(false)
		expect(GestureEvents.hasType('hold')).toBe(false)
		let el = document.createElement('div')
		let handler = vi.fn()
		let scope = {}
		GestureEvents.on(el, 'tap', handler, scope)
		touch(el, 'start')
		let end = touch(el, 'end')
		touch(el, 'start')
		touch(el, 'move', 30)
		touch(el, 'end')
		touch(el, 'start')
		touch(el, 'cancel')
		touch(el, 'end')
		expect(handler.mock.calls).toEqual([[end]])
		expect(handler.mock.contexts).toEqual([scope])
		GestureEvents.off(el, 'tap', handler, scope)
	})

	it('isolates thresholds and cancels pending holds on removal', () => {
		vi.useFakeTimers()
		let el = document.createElement('div')
		let fast = vi.fn()
		let slow = vi.fn()
		let end = vi.fn()
		GestureEvents.on(el, 'hold:start', fast, null, {becomeHoldAfterDuration: 10})
		GestureEvents.on(el, 'hold:start', slow)
		GestureEvents.on(el, 'hold:end', end)
		touch(el, 'start')
		vi.advanceTimersByTime(20)
		expect(fast).toHaveBeenCalledOnce()
		touch(el, 'end')
		expect(end).not.toHaveBeenCalled()
		touch(el, 'start')
		GestureEvents.off(el, 'hold:start', fast)
		touch(el, 'cancel')
		vi.advanceTimersByTime(1000)
		expect(slow).not.toHaveBeenCalled()
		expect(fast).toHaveBeenCalledOnce()
		touch(el, 'start')
		vi.advanceTimersByTime(500)
		touch(el, 'end')
		expect(slow).toHaveBeenCalledOnce()
		expect(end).toHaveBeenCalledOnce()
		GestureEvents.off(el, 'hold:start', slow)
		GestureEvents.off(el, 'hold:end', end)
	})

	it('cancels contacts and tap history while preserving pending once and regular subscriptions', () => {
		vi.useFakeTimers()
		let el = document.createElement('div')
		let hold = vi.fn()
		let double = vi.fn()
		let tap = vi.fn()
		GestureEvents.once(el, 'hold:start', hold)
		GestureEvents.on(el, 'double-tap', double)
		GestureEvents.on(el, 'tap', tap)
		let remove = vi.spyOn(el, 'removeEventListener')

		touch(el, 'start')
		touch(el, 'end')
		touch(el, 'start')
		GestureEvents.cancel(el)
		vi.advanceTimersByTime(600)
		touch(el, 'end')
		expect(hold).not.toHaveBeenCalled()
		expect(tap).toHaveBeenCalledOnce()
		expect(remove).not.toHaveBeenCalled()

		touch(el, 'start')
		touch(el, 'end')
		expect(double).not.toHaveBeenCalled()
		touch(el, 'start')
		touch(el, 'end')
		expect(double).toHaveBeenCalledOnce()
		touch(el, 'start')
		vi.advanceTimersByTime(600)
		expect(hold).toHaveBeenCalledOnce()
		GestureEvents.off(el, 'tap', tap)
		GestureEvents.off(el, 'double-tap', double)
	})

	it('releases native registrations after once and ignores a missing off', () => {
		let el = document.createElement('div')
		let add = vi.spyOn(el, 'addEventListener')
		let remove = vi.spyOn(el, 'removeEventListener')
		let handler = vi.fn()
		GestureEvents.off(el, 'double-tap', handler)
		expect(add).not.toHaveBeenCalled()
		GestureEvents.once(el, 'double-tap', handler)
		for (let i = 0; i < 4; i++) {
			touch(el, 'start')
			touch(el, 'end')
		}
		expect(handler).toHaveBeenCalledOnce()
		expect(remove.mock.calls.length).toBe(add.mock.calls.length)
	})

	it('resets slide translation after cancellation without committing a slide', () => {
		let el = document.createElement('div')
		let slide = vi.fn()
		let moves = vi.fn()
		GestureEvents.on(el, 'slide', slide)
		GestureEvents.on(el, 'slide:translate', moves)
		touch(el, 'start', 5)
		touch(el, 'move', 65)
		touch(el, 'cancel')
		touch(el, 'start', 10)
		let end = touch(el, 'end', 60)
		expect(moves.mock.calls.map(call => call[1].x)).toEqual([60, 0, 0])
		expect(slide.mock.calls).toEqual([[end, 'right', {x: 10, y: 0}]])
		GestureEvents.off(el, 'slide', slide)
		GestureEvents.off(el, 'slide:translate', moves)
	})
})
