import {composeJSONPatch, compactJSONPatch} from './json-patch-compactor'
import {clone} from './json-patch-common'
import {applyJSONPatch} from './json-patch-applier'
import {compareJSONPatch} from './json-patch-comparer'
import {subtractJSONPatch} from './json-patch-subtractor'
import type {
	JSONPatch,
	JSONPatchChange,
	JSONPatchPath,
	JSONArrayMember,
	JSONArrayPosition,
} from './json-patch-common'


/** Compare, construct, subtract, and apply patches to JSON-like data. */
export class JSONPatcher {

	/** Compare two JSON values. */
	static readonly compare = compareJSONPatch

	/** Apply an ordered patch to specified data. */
	static readonly apply = applyJSONPatch

	/** Combine independent snapshots by flatting and cloning. */
	static readonly compose = composeJSONPatch

	/** 
	 * Collapse redundant patch.
	 * Redundant set get removed.
	 */
	static readonly compact = compactJSONPatch

	/** Remove changes covered by later edits. */
	static readonly subtract = subtractJSONPatch

	/** Changes captured by this builder. */
	private changes: JSONPatch = []

	/** Snapshot mutable paths, selectors and payloads together. */
	private add(change: JSONPatchChange): this {
		this.changes.push(clone(change))
		return this
	}

	/** Undefined deletes a field. */
	set(path: JSONPatchPath, value: unknown): this {
		return value === undefined
			? this.delete(path)
			: this.add({type: 'set', path, after: value})
	}

	/** Delete a field or member. */
	delete(path: JSONPatchPath): this {
		return this.add({type: 'delete', path})
	}

	/** Insert at a current member, index or edge. */
	insert(path: JSONPatchPath, value: unknown, position: JSONArrayPosition = -1): this {
		return value === undefined
			? this
			: this.add({type: 'insert', path, value, position})
	}

	/** Replace a consecutive range. */
	splice(path: JSONPatchPath, index: number, deleteCount: number, values: readonly unknown[] = []): this {
		return this.add({type: 'splice', path, index, deleteCount, values})
	}

	/** Move an existing member. */
	move(path: JSONPatchPath, member: JSONArrayMember, position: JSONArrayPosition): this {
		return this.add({type: 'move', path, member, position})
	}

	/** Place the listed members first in the specified order. */
	reorder(path: JSONPatchPath, after: JSONArrayMember[]): this {
		return this.add({type: 'order', path, after})
	}

	/** Return an independent patch snapshot. */
	toPatch(): JSONPatch {
		return clone(this.changes)
	}
}
