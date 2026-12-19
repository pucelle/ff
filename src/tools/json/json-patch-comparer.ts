import {clone, isRecord, sameValue} from './json-patch-common'
import {memberKey, selectors} from './json-patch-member'
import type {JSONPatch, JSONPatchCompareOptions, JSONPatchPath} from './json-patch-common'


/** Compare two values and describe their differences as a patch. */
export function compareJSONPatch(before: unknown, after: unknown, options: JSONPatchCompareOptions = {}): JSONPatch {
	let maxDepth = options.maxDepth ?? Infinity
	if (maxDepth < 0 || maxDepth !== Infinity && !Number.isInteger(maxDepth)) {
		throw new RangeError('Maximum patch depth must be a nonnegative integer or Infinity')
	}

	let patch: JSONPatch = []
	collect(before, after, [], patch, options)
	return patch
}

/** Compare objects recursively and arrays by member selectors. */
function collect(before: any, after: any, path: JSONPatchPath, patch: JSONPatch, options: JSONPatchCompareOptions) {
	if (Object.is(before, after)) {
		return
	}

	if (path.length >= (options.maxDepth ?? Infinity)) {
		if (!sameValue(before, after)) {
			replaceValue(after, path, patch)
		}

		return
	}

	if (isRecord(before) && isRecord(after)) {
		let keys = new Set([...Object.keys(before), ...Object.keys(after)])

		for (let key of keys) {
			let memberPath = [...path, key]

			if (before[key] !== undefined && after[key] !== undefined) {
				collect(before[key], after[key], memberPath, patch, options)
			}
			else if (after[key] !== undefined) {
				patch.push({type: 'set', path: memberPath, after: clone(after[key])})
			}
			else if (before[key] !== undefined) {
				patch.push({type: 'delete', path: memberPath})
			}
		}
	}
	else if (Array.isArray(before) && Array.isArray(after)) {
		collectArray(before, after, path, patch, options)
	}
	else {
		replaceValue(after, path, patch)
	}
}

/** Replace one changed value without descending further. */
function replaceValue(after: any, path: JSONPatchPath, patch: JSONPatch) {
	if (after !== undefined) {
		patch.push({type: 'set', path, after: clone(after)})
	}
	else {
		patch.push({type: 'delete', path})
	}
}

/** Match typed primitive values and typed IDs; use indexes for other records. */
function collectArray(before: any[], after: any[], path: JSONPatchPath, patch: JSONPatch, options: JSONPatchCompareOptions) {
	let previous = selectors(before, options.identity)
	let current = selectors(after, options.identity)
	let targets = new Map(current.map((member, index) => [memberKey(member), index]))
	let survivors = new Map<number, number>()
	let removed: number[] = []

	// Edit matched items before their original positions can shift.
	for (let [index, member] of previous.entries()) {
		let target = targets.get(memberKey(member))

		if (target === undefined) {
			removed.push(index)
		}
		else {
			survivors.set(target, survivors.size)
			collect(before[index], after[target], [...path, member], patch, options)
		}
	}

	// Higher indexes and duplicate occurrences disappear first.
	for (let index of removed.reverse()) {
		patch.push({type: 'delete', path: [...path, previous[index]]})
	}

	// Address anonymous survivors by their positions after removal, before permutation.
	let order: typeof current = []
	let reordered = false

	for (let [target, member] of current.entries()) {
		let index = survivors.get(target)
		if (index !== undefined) {
			reordered ||= index !== order.length
			order.push('index' in member ? {index} : member)
		}
	}

	if (reordered) {
		patch.push({type: 'order', path, after: order})
	}

	// Insert left to right. The preceding target already exists at its final position.
	for (let index of current.keys()) {
		if (survivors.has(index)) {
			continue
		}

		let left = current[index - 1]
		let right = current[index + 1]
		
		let position = left && 'id' in left ? {after: left}
			: right && 'id' in right && survivors.has(index + 1) ? {before: right}
			: index

		patch.push({type: 'insert', path, position, value: clone(after[index])})
	}
}
