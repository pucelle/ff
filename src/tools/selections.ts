import {EventFirer, Observed, UnObserved, untracked} from 'lupos'


/** Selection membership change after one microtask. */
export interface SelectionChange<T> {

	/** New members. */
	added: T[]

	/** Removed members. */
	removed: T[]

	/** Independent final snapshot. */
	selected: T[]
}

/** Batched selection events. */
export interface SelectionEvents<T> {

	/** After selected. */
	selected(items: T[]): void

	/** After deselected. */
	deselected(items: T[]): void

	/** Each time selection change. */
	'selection-changed'(change: SelectionChange<T>): void
}


/** One ordered membership set and notification batch for all overlapping selections. */
class SelectionState<T> implements Observed {

	/** Membership in insertion order. */
	readonly selected: Observed<Set<T>> = new Set<T>()

	/** All active selections, including the unrestricted one. */
	readonly selections: UnObserved<Set<Selections<T>>> = new Set<Selections<T>>()

	/** Original membership of each changed item in the current batch. */
	readonly pending: UnObserved<Map<T, boolean>> = new Map<T, boolean>()

	/** Outstanding editing locks. */
	@untracked
	locks = 0
}


/** An ordered selection or a live, writable subset of one. */
export class Selections<T = any> extends EventFirer<SelectionEvents<T>> implements Observed {

	/** Only allocate storage on first use, so creating a subset never allocates a second set. */
	@untracked
	private shared?: SelectionState<T>

	/** Restriction inherited by nested subsets. */
	@untracked
	private predicate?: (item: T) => boolean

	/** Independent Shift-selection anchor. */
	private latestTouched: T | null = null

	/** Register the unrestricted selection on first use. */
	private get state(): SelectionState<T> {
		if (!this.shared) {
			this.shared = new SelectionState<T>()
			this.shared.selections.add(this)
		}

		return this.shared
	}

	/** Create a live subset. Nested predicates retain the outer restriction. */
	createSubset<U extends T>(predicate: (item: T) => item is U): Selections<U>
	createSubset(predicate: (item: T) => boolean): Selections<T>
	createSubset(predicate: (item: T) => boolean): Selections<T> {
		let outer = this.predicate
		let subset = new Selections<T>()

		subset.predicate = outer ? item => outer(item) && predicate(item) : predicate
		subset.shared = this.state
		subset.shared.selections.add(subset)

		return subset
	}

	/** Stop receiving changes without disturbing other selections. */
	dispose() {
		this.shared?.selections.delete(this)
	}

	/** Suspend edits across all subsets until the returned function is called. */
	lock() {
		let state = this.state
		let released = false
		state.locks++

		return () => {
			if (!released) {
				released = true
				state.locks--
			}
		}
	}

	/** Membership in this subset. */
	hasSelected(item: T): item is T {
		return this.state.selected.has(item) && this.accepts(item)
	}

	/** Match all items unless this selection has a restriction. */
	private accepts(item: T) {
		return !this.predicate || this.predicate(item)
	}

	/** Iterate without copying the membership set. */
	*values(): IterableIterator<T> {
		for (let item of this.state.selected) {
			if (this.accepts(item)) {
				yield item
			}
		}
	}

	/** Independent snapshot for range selection and clipboard commands. */
	getSelected(): T[] {
		return [...this.values()]
	}

	/** Saves the selection order and the independent Shift anchors affected by a temporary edit. */
	snapshot(): {items: T[], restore: () => void} {
		let items = this.getSelected()
		let anchors = Array.from(this.state.selections, selection => [selection, selection.latestTouched] as const)

		return {
			items,
			restore: () => {
				if (this.state.locks) {
					return
				}

				this.clear()
				this.change(items, true, false)

				for (let [selection, anchor] of anchors) {
					selection.latestTouched = anchor
				}
			},
		}
	}

	/** Check for any member, including falsy values. */
	hasAnySelected() {
		return !this.values().next().done
	}

	/** Count unrestricted selections in constant time. */
	getSelectedCount() {
		if (!this.predicate) {
			return this.state.selected.size
		}

		let count = 0
		for (let _item of this.values()) {
			count++
		}

		return count
	}

	/** First selected item. */
	getFirstSelected(): T | null {
		return this.values().next().value ?? null
	}

	/** Last selected item. */
	getLatestSelected(): T | null {
		let latest: T | null = null
		for (let item of this.values()) {
			latest = item
		}
		return latest
	}

	/** Anchor for shift selection. */
	getLatestTouched() {
		return this.latestTouched
	}

	/** Selects matching items from an iterable. Pass a single item as `[item]`. */
	select(items: Iterable<T>) {
		this.change(items, true)
	}

	/** Deselects matching items from an iterable. Pass a single item as `[item]`. */
	deselect(items: Iterable<T>) {
		this.change(items, false)
	}

	/**
	 * Replaces this subset from an iterable. Retained items keep their order.
	 * New items follow input order, and the last accepted item becomes
	 * the Shift-selection anchor.
	 * Pass a single item as `[item]`, including strings and arrays.
	 */
	selectOnly(items: Iterable<T>) {

		// Replay one-shot iterators without losing repeated touches.
		if (!(items instanceof Set) && !Array.isArray(items)) {
			items = [...items]
		}

		this.limitSelectionAt(items)
		this.change(items, true)
	}

	/** Removes selected items outside the supplied range. */
	limitSelectionAt(items: Iterable<T>) {
		let keep = items instanceof Set ? items : new Set(items)
		this.change(this.outside(keep), false, false)
	}

	/** Stream removal candidates. The mutation applies the subset restriction once. */
	private *outside(keep: Set<T>) {
		for (let item of this.state.selected) {
			if (!keep.has(item)) {
				yield item
			}
		}
	}

	/** Toggle and return the resulting state. */
	toggleSelect(item: T): boolean {
		this.change([item], !this.hasSelected(item))
		return this.hasSelected(item)
	}

	/** Clear only matching members. */
	clear() {
		this.change(this.state.selected, false, false)
	}

	/** Shift selects a range. Ctrl, Meta or disabled exclusive selection toggles one item. */
	selectByMouseEvent(index: number, allData: T[], e: MouseEvent, selectOnlyIfNoControlKey = true) {
		if (e.shiftKey) {
			this.selectRange(index, allData)
		}
		else if (e.ctrlKey || e.metaKey || !selectOnlyIfNoControlKey) {
			this.toggleSelect(allData[index])
		}
		else {
			this.selectOnly([allData[index]])
		}
	}

	/** Preserve list order and leave the clicked endpoint as the next anchor. */
	private selectRange(index: number, allData: T[]) {
		let anchor = this.getLatestTouched()
		let from = anchor === null ? 0 : Math.max(0, allData.indexOf(anchor))
		let range = allData.slice(Math.min(from, index), Math.max(from, index) + 1)

		if (index < from) {
			range.push(allData[index])
		}

		this.change(range, !this.hasSelected(allData[index]))
	}

	/** Update shared membership and touch only matching selections. */
	private change(items: Iterable<T>, include: boolean, touch = true) {
		let state = this.state
		if (state.locks) {
			return
		}

		for (let item of items) {
			if (!this.accepts(item)) {
				continue
			}

			if (state.selected.has(item) !== include) {
				this.updateMembership(item, include)
			}

			if (touch) {
				for (let selection of state.selections) {
					if (selection === this || selection.accepts(item)) {
						selection.touch(item)
					}
				}
			}
		}
	}

	/** Keep anchor changes independent of membership invalidation. */
	private touch(item: T) {
		if (this.latestTouched !== item) {
			this.latestTouched = item
		}
	}

	/** Save the original membership once, even if an item changes several times. */
	private updateMembership(item: T, include: boolean) {
		let {pending, selected} = this.state

		if (!pending.size) {
			queueMicrotask(() => this.flush())
		}

		if (!pending.has(item)) {
			pending.set(item, !include)
		}

		if (include) {
			selected.add(item)
		}
		else {
			selected.delete(item)
		}
	}

	/** Compute net changes once and take all snapshots before listeners can edit again. */
	private flush() {
		let {pending, selected, selections} = this.state
		let added: T[] = []
		let removed: T[] = []

		for (let [item, before] of pending) {
			if (selected.has(item) !== before) {
				(before ? removed : added).push(item)
			}
		}

		pending.clear()

		if (!added.length && !removed.length) {
			return
		}

		let notifications: (() => void)[] = []

		for (let selection of selections) {
			if (selection.hasListeners()) {
				let notify = selection.collectChange(added, removed)
				if (notify) {
					notifications.push(notify)
				}
			}
		}

		for (let notify of notifications) {
			notify()
		}
	}

	/** Collect only the requested deltas and snapshots for this selection. */
	private collectChange(added: T[], removed: T[]) {
		let snapshot = this.hasListenerType('selection-changed')

		let additions = snapshot || this.hasListenerType('selected')
			? added.filter(this.accepts, this)
			: []

		let removals = snapshot || this.hasListenerType('deselected')
			? removed.filter(this.accepts, this)
			: []

		if (!additions.length && !removals.length) {
			return undefined
		}

		let selected = snapshot ? this.getSelected() : undefined

		return () => this.fireChange(additions, removals, selected)
	}

	/** Deliver deltas before the combined change event. */
	private fireChange(added: T[], removed: T[], selected?: T[]) {
		if (added.length) {
			this.fire('selected', added)
		}

		if (removed.length) {
			this.fire('deselected', removed)
		}

		if (selected) {
			this.fire('selection-changed', {added, removed, selected})
		}
	}
}
