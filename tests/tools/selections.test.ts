import {beginTrack, endTrack, runTracked} from 'lupos'
import {Selections} from '../../src'
import {Selections as CompiledSelections} from '../../out/tools/selections.js'
import {describe, expect, expectTypeOf, it, vi} from 'vitest'


describe('Selections', () => {
	it('adds and removes items from sets and single-use iterators', () => {
		let selection = new CompiledSelections<string>()
		selection.select(new Set(['alpha', 'beta']))
		selection.select(['gamma', 'alpha'].values())
		expect(selection.getSelected()).toEqual(['alpha', 'beta', 'gamma'])
		expect(selection.getLatestTouched()).toBe('alpha')

		selection.deselect(new Set(['beta']))
		expect(selection.getSelected()).toEqual(['alpha', 'gamma'])
		selection.deselect(selection.values())
		expect(selection.hasAnySelected()).toBe(false)
		expect(selection.getLatestTouched()).toBe('gamma')
	})

	it('restores selection order and independent Shift anchors after a temporary edit', () => {
		let selection = new CompiledSelections<number>()
		let even = selection.createSubset(value => value % 2 === 0)
		selection.select([0, 1, 2])
		selection.deselect([3])
		let snapshot = selection.snapshot()

		selection.selectOnly([2, 4])
		let unlock = selection.lock()
		snapshot.restore()
		expect(selection.getSelected()).toEqual([2, 4])
		unlock()
		snapshot.restore()

		expect(selection.getSelected()).toEqual([0, 1, 2])
		expect(selection.getLatestTouched()).toBe(3)
		expect(even.getLatestTouched()).toBe(2)
	})

	it('uses a falsy item as the shift-selection anchor', () => {
		let selections = new Selections<number>()
		let data = [2, 0, 1, 3]
		selections.select([0])

		selections.selectByMouseEvent(2, data, {shiftKey: true, ctrlKey: false} as MouseEvent)
		expect([...selections.getSelected()]).toEqual([0, 1])
	})

	it('shares filtered selection, snapshots, locks and net changes', async () => {
		let selection = new Selections<number>()
		selection.select([0, 1])
		await Promise.resolve()
		let even = selection.createSubset(n => n % 2 === 0)
		let before = even.getSelected()
		let changes: number[][] = []
		even.on('deselected', items => changes.push(items))
		let release = even.lock()
		let second = selection.lock()
		release()
		release()
		selection.clear()
		expect(selection.getSelected()).toEqual([0, 1])
		second()
		even.select([2])
		even.clear()
		await Promise.resolve()
		expect(before).toEqual([0])
		expect(selection.getSelected()).toEqual([1])
		expect(changes).toEqual([[0]])
	})

	it('narrows nested subsets and preserves other selections during replacement', () => {
		let all = new Selections<number | string>()
		let numbers = all.createSubset(item => typeof item === 'number')
		let positive = numbers.createSubset(item => item > 0)
		expectTypeOf(numbers).toEqualTypeOf<Selections<number>>()

		all.select([-1, 1, '2'])
		expect(positive.getSelected()).toEqual([1])
		positive.selectOnly([3, -2])
		expect(all.getSelected()).toEqual([-1, '2', 3])
		expect(numbers.getSelectedCount()).toBe(2)
		expect(positive.getSelectedCount()).toBe(1)
		positive.clear()
		expect(all.getSelected()).toEqual([-1, '2'])
	})

	it('selects a string or array as one item when wrapped in an array', () => {
		let selection = new Selections<string | number[]>()
		let row = [1, 2]

		selection.selectOnly(['file'])
		expect(selection.getSelected()).toEqual(['file'])

		selection.selectOnly([row])
		expect(selection.getSelectedCount()).toBe(1)
		expect(selection.getFirstSelected()).toBe(row)
	})

	it('replays a single-use iterator without losing the last repeated anchor', () => {
		let selection = new Selections<number>()
		selection.select([1, 3])
		selection.selectOnly([0, 1, 2, 0].values())
		expect(selection.getSelected()).toEqual([1, 0, 2])
		expect(selection.getLatestTouched()).toBe(0)

		selection.selectOnly([0, 2, 0])
		expect(selection.getSelected()).toEqual([0, 2])
		expect(selection.getLatestTouched()).toBe(0)
		selection.selectOnly([])
		expect(selection.hasAnySelected()).toBe(false)
	})

	it('replaces a compiled subset from a set while respecting locks and batched events', async () => {
		let all = new CompiledSelections<number>()
		let even = all.createSubset(item => item % 2 === 0)
		let keep = new Set([4, 6, 3])
		all.select([1, 2, 4])
		await Promise.resolve()

		let changes = vi.fn()
		even.on('selection-changed', changes)
		let release = all.lock()
		even.selectOnly(keep)
		expect(all.getSelected()).toEqual([1, 2, 4])
		expect(even.getLatestTouched()).toBe(4)
		release()

		even.selectOnly(keep)
		expect(all.getSelected()).toEqual([1, 4, 6])
		expect(even.getLatestTouched()).toBe(6)
		expect([...keep]).toEqual([4, 6, 3])
		expect(changes).not.toHaveBeenCalled()
		await Promise.resolve()
		expect(changes).toHaveBeenCalledExactlyOnceWith({
			added: [6],
			removed: [2],
			selected: [4, 6],
		})
	})

	it('maintains independent anchors for overlapping subsets including deselection', () => {
		let all = new Selections<string>()
		let branchLike = all.createSubset(item => item !== 'line')
		let branches = branchLike.createSubset(item => item.startsWith('branch'))
		let summaries = all.createSubset(item => item === 'summary')
		branches.select(['branch1'])
		summaries.select(['summary'])
		all.select(['line'])
		expect(branches.getLatestTouched()).toBe('branch1')
		expect(branchLike.getLatestTouched()).toBe('summary')
		expect(all.getLatestTouched()).toBe('line')

		branches.deselect(['branch1'])
		expect(branchLike.getLatestTouched()).toBe('branch1')
		expect(summaries.getLatestTouched()).toBe('summary')
		expect(all.getSelected()).toEqual(['summary', 'line'])
	})

	it('subscribes only to shared membership when reading a subset', () => {
		let all = new CompiledSelections<number>()
		let even = all.createSubset(item => item % 2 === 0)
		all.select([2])

		let tracker = beginTrack({iid: 0, willUpdate() {}, update() {}})
		try {
			expect(even.hasSelected(2)).toBe(true)
			expect(even.getSelectedCount()).toBe(1)
		}
		finally {
			endTrack()
		}

		let state = even['shared']!
		expect(tracker.dependencies.has(state.selected, '')).toBe(true)
		for (let key of ['shared', 'predicate', 'revision', 'latestTouched']) {
			expect(tracker.dependencies.has(even, key)).toBe(false)
		}
	})

	it('shares membership dependencies while tracking touches separately', () => {
		let all = new CompiledSelections<string>()
		let branches = all.createSubset(item => item.startsWith('branch'))
		let branchLike = all.createSubset(item => item !== 'line')
		let allObserver = {iid: 0, willUpdate: vi.fn(), update: vi.fn()}
		let branchObserver = {iid: 1, willUpdate: vi.fn(), update: vi.fn()}
		let likeObserver = {iid: 2, willUpdate: vi.fn(), update: vi.fn()}
		let touchObserver = {iid: 3, willUpdate: vi.fn(), update: vi.fn()}
		runTracked(allObserver, () => all.getSelectedCount())
		runTracked(branchObserver, () => branches.hasSelected('branch1'))
		runTracked(likeObserver, () => branchLike.getSelected())
		runTracked(touchObserver, () => branches.getLatestTouched())

		all.select(['summary'])
		expect(allObserver.willUpdate).toHaveBeenCalledTimes(1)
		expect(likeObserver.willUpdate).toHaveBeenCalledTimes(1)
		expect(branchObserver.willUpdate).toHaveBeenCalledTimes(1)
		expect(branches.getSelected()).toEqual([])
		expect(touchObserver.willUpdate).not.toHaveBeenCalled()

		branches.select(['branch1', 'branch2'])
		expect(branchObserver.willUpdate).toHaveBeenCalledTimes(3)
		expect(likeObserver.willUpdate).toHaveBeenCalledTimes(3)
		expect(branches.getLatestTouched()).toBe('branch2')
		touchObserver.willUpdate.mockClear()
		all.select(['branch2'])
		expect(touchObserver.willUpdate).not.toHaveBeenCalled()
		all.select(['branch1'])
		expect(touchObserver.willUpdate).toHaveBeenCalledTimes(1)
		expect(branchObserver.willUpdate).toHaveBeenCalledTimes(3)
	})

	it('tracks every nested membership query against the same set', () => {
		let all = new CompiledSelections<number>()
		let even = all.createSubset(item => item % 2 === 0)
		let positive = even.createSubset(item => item > 0)
		let queries: (() => unknown)[] = [
			() => positive.hasSelected(2),
			() => positive.hasAnySelected(),
			() => positive.getSelectedCount(),
			() => positive.getFirstSelected(),
			() => positive.getLatestSelected(),
			() => positive.getSelected(),
			() => [...positive.values()],
		]

		let observers = queries.map((read, iid) => {
			let observer = {iid, willUpdate: vi.fn(), update: vi.fn()}
			runTracked(observer, read)
			return observer
		})

		/** Each actual set mutation invalidates all membership readers. */
		function expectChanges(count: number) {
			for (let observer of observers) {
				expect(observer.willUpdate).toHaveBeenCalledTimes(count)
				observer.willUpdate.mockClear()
			}
		}

		all.select([-2, 1])
		expectChanges(2)
		expect(positive.getSelected()).toEqual([])

		even.select([2, 4, 6])
		expectChanges(3)
		all.select([2])
		expectChanges(0)
		all.deselect([-2, 1])
		expectChanges(2)

		positive.clear()
		expectChanges(3)
	})

	it('prepares independent snapshots before reentrant edits', async () => {
		let all = new Selections<number>()
		let even = all.createSubset(item => item % 2 === 0)
		let changes = vi.fn()
		all.once('selected', () => even.select([4]))
		even.on('selection-changed', changes)
		all.select([1, 2])
		all.deselect([1])
		expect(changes).not.toHaveBeenCalled()
		await Promise.resolve()
		expect(changes).toHaveBeenCalledExactlyOnceWith({added: [2], removed: [], selected: [2]})
		await Promise.resolve()
		expect(changes).toHaveBeenLastCalledWith({added: [4], removed: [], selected: [2, 4]})
	})

	it('avoids snapshots for silent, delta-only and unaffected selections', async () => {
		let all = new Selections<number>()
		let even = all.createSubset(item => item % 2 === 0)
		let odd = all.createSubset(item => item % 2 !== 0)
		let snapshots = [all, even, odd].map(selection => vi.spyOn(selection, 'getSelected'))
		let selected = vi.fn()
		even.on('selected', selected)
		odd.on('selection-changed', vi.fn())
		all.select([2])
		await Promise.resolve()
		expect(selected).toHaveBeenCalledWith([2])
		for (let snapshot of snapshots) {
			expect(snapshot).not.toHaveBeenCalled()
		}
	})

	it('disposes one registration while nested subsets remain live', async () => {
		let all = new Selections<number>()
		let positive = all.createSubset(item => item > 0)
		let small = positive.createSubset(item => item < 5)
		let parentChanged = vi.fn()
		let childChanged = vi.fn()
		positive.on('selected', parentChanged)
		small.on('selected', childChanged)
		positive.dispose()
		all.select([-1, 1, 6])
		await Promise.resolve()
		expect(parentChanged).not.toHaveBeenCalled()
		expect(childChanged).toHaveBeenCalledWith([1])
	})

	it('keeps list order and the clicked anchor for backward Shift ranges', () => {
		let selection = new Selections<number>()
		let data = [0, 1, 2, 3, 4]
		let shift = {shiftKey: true} as MouseEvent
		selection.select([4])
		selection.selectByMouseEvent(1, data, shift)
		expect(selection.getSelected()).toEqual([4, 1, 2, 3])
		expect(selection.getLatestTouched()).toBe(1)

		selection.selectByMouseEvent(3, data, shift)
		expect(selection.getSelected()).toEqual([4])
		expect(selection.getLatestTouched()).toBe(3)
	})

	it('toggles modified clicks and replaces the selection for plain clicks', () => {
		let selection = new Selections<string>()
		let data = ['a', 'b', 'c']
		selection.selectByMouseEvent(0, data, {} as MouseEvent)
		selection.selectByMouseEvent(1, data, {ctrlKey: true} as MouseEvent)
		selection.selectByMouseEvent(2, data, {metaKey: true} as MouseEvent)
		expect(selection.getSelected()).toEqual(data)
		selection.selectByMouseEvent(1, data, {} as MouseEvent, false)
		expect(selection.getSelected()).toEqual(['a', 'c'])
		selection.selectByMouseEvent(2, data, {} as MouseEvent)
		expect(selection.getSelected()).toEqual(['c'])
	})

	it('streams consecutive removals without reading snapshots or changing the anchor', () => {
		let all = new Selections<number>()
		let even = all.createSubset(item => item % 2 === 0)
		let snapshot = vi.spyOn(even, 'getSelected')
		all.select([0, 2, 4, 5, 6, 8])
		even.limitSelectionAt(new Set([6, 8]).values())
		expect(all.getSelected()).toEqual([5, 6, 8])
		expect(even.getSelectedCount()).toBe(2)
		even.clear()
		expect(all.getSelected()).toEqual([5])
		expect(even.getLatestTouched()).toBe(8)
		expect(snapshot).not.toHaveBeenCalled()
	})

	it('delivers only net changes when a subset starts a shared batch', async () => {
		let all = new Selections<number>()
		let even = all.createSubset(item => item % 2 === 0)
		all.select([1, 2, 4])
		await Promise.resolve()

		let changes = vi.fn()
		let subsetChanges = vi.fn()
		all.on('selection-changed', changes)
		even.on('selection-changed', subsetChanges)
		even.deselect([2, 4])
		all.select([4, 6, 7, 8])
		all.deselect([8])
		await Promise.resolve()

		expect(changes).toHaveBeenCalledExactlyOnceWith({
			added: [6, 7],
			removed: [2],
			selected: [1, 4, 6, 7],
		})
		expect(subsetChanges).toHaveBeenCalledExactlyOnceWith({
			added: [6],
			removed: [2],
			selected: [4, 6],
		})
	})
})
