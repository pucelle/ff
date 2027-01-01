// @vitest-environment happy-dom

import {afterEach, expect, it, vi} from 'vitest'
import * as PopupControl from '../../src/events/popup-control'
import * as PopupStacker from '../../src/events/popup-stacker'


afterEach(() => {
	vi.useRealTimers()
})


it('unlocks before the next hover, cancels hiding on reentry and ignores touch', () => {
	vi.useFakeTimers()
	let trigger = document.createElement('button')
	let popup = document.createElement('div')
	let hide = vi.fn()
	let cancel = PopupControl.on(trigger, popup, hide, {delay: 200, mouseIn: true})

	try {
		trigger.dispatchEvent(new PointerEvent('pointerleave', {pointerType: 'touch'}))
		document.dispatchEvent(new PointerEvent('pointermove', {pointerType: 'touch'}))
		expect(PopupStacker.hasLocked(trigger)).toBe(true)

		trigger.dispatchEvent(new PointerEvent('pointerleave', {pointerType: 'mouse', relatedTarget: popup}))
		expect(PopupStacker.hasLocked(trigger)).toBe(true)
		popup.dispatchEvent(new PointerEvent('pointerleave', {pointerType: 'mouse'}))
		expect(PopupStacker.hasLocked(trigger)).toBe(false)
		popup.dispatchEvent(new PointerEvent('pointerenter', {pointerType: 'touch'}))
		expect(PopupStacker.hasLocked(trigger)).toBe(false)

		vi.advanceTimersByTime(100)
		trigger.dispatchEvent(new PointerEvent('pointerenter', {pointerType: 'pen'}))
		vi.advanceTimersByTime(200)
		expect(hide).not.toHaveBeenCalled()
		expect(PopupStacker.hasLocked(trigger)).toBe(true)

		document.dispatchEvent(new PointerEvent('pointermove', {pointerType: 'pen'}))
		expect(PopupStacker.hasLocked(trigger)).toBe(false)
		vi.advanceTimersByTime(199)
		expect(hide).not.toHaveBeenCalled()
		vi.advanceTimersByTime(1)
		expect(hide).toHaveBeenCalledOnce()
	}
	finally {
		cancel()
	}

	trigger.dispatchEvent(new PointerEvent('pointerenter', {pointerType: 'mouse'}))
	expect(PopupStacker.hasLocked(trigger)).toBe(false)
})
