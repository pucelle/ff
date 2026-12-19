import {pathStartsWith} from './json-patch-member'
import {clone} from './json-patch-common'
import type {JSONPatch, JSONPatchChange, JSONPatchPath} from './json-patch-common'


/** Snapshot sequential operations without changing their addresses. */
export function composeJSONPatch(...patches: JSONPatch[]): JSONPatch {
	return clone(patches.flat())
}

/**
 * Collapse repeated sets within a run of writes to sibling fields.
 * Parent replacements, deletes and array operations interrupt the run.
 */
export function compactJSONPatch<C extends JSONPatchChange>(patch: readonly C[]): C[] {
	let result: C[] = []
	let fields = new Map<string, number>()
	let parent: JSONPatchPath | undefined

	for (let change of patch) {
		let path = change.path
		let key = path.at(-1)

		if (change.type !== 'set'
			|| typeof key !== 'string'
			|| change.after === undefined
			|| path.some(part => typeof part !== 'string')
		) {
			fields.clear()
			result.push(clone(change))
			continue
		}

		if (!parent || parent.length !== path.length - 1 || !pathStartsWith(parent, path)) {
			fields.clear()
			parent = path.slice(0, -1)
		}

		let index = fields.get(key)
		if (index === undefined) {
			fields.set(key, result.length)
			result.push(clone(change))
		}
		else {
			result[index] = clone(change)
		}
	}

	return result
}
