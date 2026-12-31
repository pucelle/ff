import {validateJSONPatch} from './json-patch-validation'
import {clone, isRecord, sameContainer, sameValue} from './json-patch-common'
import {
	findMemberIndex, getMember, getMemberId, isArrayIndex, memberKey, resolvePosition, selectors, validateMemberIds,
} from './json-patch-member'
import type {JSONPatch, JSONPatchApplyOptions, JSONPatchApplyResult, JSONPatchPath, JSONArrayMember, JSONPatchChange as Change} from './json-patch-common'
export type {JSONPatch, JSONPatchApplyOptions, JSONPatchApplyResult} from './json-patch-common'


/** Signal that the final value has already been restored from source. */
const RECOVERED = Symbol()


/** Location used to recover the current selector after an ancestor changes identity. */
interface Location {
	array: any[]
	index: number
	depth: number
}


/** Apply in place, collecting inverse operations only for the values touched. */
export function applyJSONPatch<T>(data: T, patch: JSONPatch, options: JSONPatchApplyOptions = {}): JSONPatchApplyResult<T> {
	if (!patch.length) {
		return {data, undo: []}
	}

	if (options.strict) {
		validateJSONPatch(patch)
	}

	return new PatchApplication(options).apply(data, patch)
}


/** Per-application state, isolated from reentrant calls and later applications. */
class PatchApplication {

	/** Policy supplied by the caller. */
	private options: JSONPatchApplyOptions

	/** Inverses in execution order, reversed once on success. */
	private undo?: JSONPatch

	/** Final source snapshots already include all descendant edits. */
	private recovered?: WeakSet<object>

	/** Retain original references for strict rollback independently of exported undo. */
	private rollback?: (() => void)[]

	/** Strict observers see committed changes only. */
	private notifications?: [object, string][]

	/** Array ancestors on the current path. */
	private locations: Location[] = []

	constructor(options: JSONPatchApplyOptions) {
		this.options = options
		if (options.generateUndo !== false) {
			this.undo = []
		}

		if (options.strict) {
			this.rollback = []
			if (options.onChange) {
				this.notifications = []
			}
		}
	}

	/** Process changes atomically in strict mode. */
	apply<T>(data: T, patch: JSONPatch): JSONPatchApplyResult<T> {
		let source = this.options.source
		try {
			if (source !== undefined && !sameContainer(data, source)) {
				this.validateValue(source)
				this.restore([], data)

				data = clone(source) as T
			}
			else {
				for (let change of patch) {
					this.locations.length = 0
					data = this.execute(data, change)
				}
			}
		}
		catch (error) {
			if (this.rollback) {
				restoreReferences(this.rollback)
			}

			throw error
		}

		if (this.notifications) {
			for (let [target, key] of this.notifications) {
				this.options.onChange!(target, key)
			}
		}

		let result: JSONPatchApplyResult<T> = {data, undo: this.undo?.reverse() ?? []}
		let changes = this.rollback
		
		if (changes && this.options.retainRollback) {
			result.rollback = () => restoreReferences(changes)
		}

		return result
	}

	/** Resolve a field or collection relative to the current root. */
	private execute<T>(data: T, change: Change): T {
		let path = change.path

		if (!Array.isArray(path)) {
			throw new TypeError('Invalid patch path')
		}

		if (change.type === 'set' || change.type === 'delete') {
			let value = change.type === 'set' ? change.after : undefined

			if (!path.length) {
				this.validateValue(value)

				if (sameValue(data, value)) {
					return data
				}

				this.restore([], data)

				return clone(value) as T
			}

			let parent = this.getAt(data, path.slice(0, -1))
			if (parent === RECOVERED) {
				return data
			}
			let key = path.at(-1)!

			if (typeof key === 'string' && isRecord(parent)) {
				this.validateValue(value)
				this.write(parent, key, value, path)
			}
			else if (typeof key !== 'string' && Array.isArray(parent)) {
				this.member(parent, key, value, path.slice(0, -1))
			}
			else {
				this.invalid('Missing patch parent')
			}
		}
		else {
			let target = this.getAt(data, path)

			if (target === RECOVERED) {
				return data
			}
			if (!Array.isArray(target)) {
				this.invalid('Expected array target')
			}
			else if (change.type === 'order') {
				this.order(target, change)
			}
			else if (change.type === 'splice') {
				this.splice(target, change)
			}
			else if (change.type === 'insert' || change.type === 'move') {
				this.positioned(target, change)
			}
			else {
				throw new TypeError('Unsupported patch operation')
			}
		}

		return data
	}

	/** Preserve permissive missing-target behavior unless strict validation was requested. */
	private invalid(message: string) {
		if (this.options.strict) {
			throw new Error(message)
		}
	}

	/** Check only newly supplied subtrees for duplicate identities. */
	private validateValue(value: unknown) {
		if (!this.options.strict || !value || typeof value !== 'object') {
			return
		}

		if (Array.isArray(value)) {
			validateMemberIds(value, this.options.identity)
		}

		for (let child of Object.values(value)) {
			this.validateValue(child)
		}
	}

	/** Follow own fields and current member selectors. Recover missing containers from source. */
	private getAt(data: any, path: JSONPatchPath): any {
		let target = data
		let source: any = this.options.source

		for (let depth = 0; depth < path.length; depth++) {
			let part = path[depth]

			if (typeof part === 'string') {
				if (!isRecord(target)) {
					return undefined
				}

				let value = Object.hasOwn(target, part) ? target[part] : undefined
				let edited = isRecord(source) && Object.hasOwn(source, part) ? source[part] : undefined
				if (edited && typeof edited === 'object' && !sameContainer(value, edited)) {
					this.validateValue(edited)
					this.write(target, part, edited, path.slice(0, depth + 1))

					this.recovered ??= new WeakSet()
					this.recovered.add(target[part])
					return RECOVERED
				}

				target = value
				source = edited
			}
			else {
				if (!Array.isArray(target)) {
					return undefined
				}

				let index = findMemberIndex(target, part, this.options.identity)

				if (index < 0) {
					return undefined
				}

				if (this.undo || this.rollback) {
					this.locations.push({array: target, index, depth})
				}

				target = target[index]
				source = Array.isArray(source) ? source[findMemberIndex(source, part, this.options.identity)] : undefined
			}

			if (this.recovered?.has(target)) {
				return RECOVERED
			}
		}

		return target
	}

	/** Resolve changed ancestor identities at the moment the inverse is recorded. */
	private inversePath(path: JSONPatchPath): JSONPatchPath {
		let result = [...path]

		for (let {array, index, depth} of this.locations) {
			result[depth] = getMember(array, index, this.options.identity)
		}

		return result
	}

	/** Undo a field change or root replacement. */
	private restore(path: JSONPatchPath, before: unknown) {
		if (this.undo) {
			let address = this.inversePath(path)

			this.undo.push(before === undefined
				? {type: 'delete', path: address}
				: {type: 'set', path: address, after: clone(before)})
		}
	}

	/** Record both user-facing undo and reference-preserving failure recovery. */
	private write(parent: Record<string, any>, key: string, value: any, path: JSONPatchPath) {
		let exists = Object.hasOwn(parent, key)
		let before = exists ? parent[key] : undefined

		if (!exists && value === undefined) {
			this.invalid('Missing field: ' + key)
			return
		}

		if (key === '__proto__') {
			throw new TypeError('Invalid patch field')
		}

		if (sameValue(before, value)) {
			return
		}

		let next = clone(value)
		if (value === undefined) {
			delete parent[key]
		}
		else {
			parent[key] = next
		}

		this.rollback?.push(() => {
			if (exists) {
				parent[key] = before
			}
			else {
				delete parent[key]
			}
		})

		this.restore(path, before)

		this.changed(parent, key)
	}

	/** Check edited member identities and defer strict notifications until commit. */
	private changed(target: object, key = '') {
		if (this.options.strict) {
			for (let {array} of this.locations) {
				validateMemberIds(array, this.options.identity)
			}
		}

		if (this.notifications) {
			this.notifications.push([target, key])
		}
		else {
			this.options.onChange?.(target, key)
		}
	}

	/** Resolve a field-style assignment or deletion on an array. */
	private member(array: any[], member: JSONArrayMember, value: any, path: JSONPatchPath) {
		let index = findMemberIndex(array, member, this.options.identity)
		if (index < 0) {
			if (value === undefined) {
				this.invalid('Missing array member')
				return
			}
			if (this.options.strict && 'id' in member && getMemberId(value, this.options.identity) !== member.id) {
				throw new Error('Missing array member or mismatched ID')
			}
		}

		this.replaceRange(array, path, index < 0 ? array.length : index, Number(index >= 0),
			value === undefined ? [] : [value])
	}

	/** Clip permissive splices at the tail. */
	private splice(array: any[], change: Extract<Change, {type: 'splice'}>) {
		let {index, deleteCount, values, path} = change

		if (!isArrayIndex(index) || !isArrayIndex(deleteCount)) {
			throw new RangeError('Invalid splice range')
		}

		if (index + deleteCount > array.length) {
			this.invalid('Splice range exceeds array length')
		}

		index = Math.min(index, array.length)
		this.replaceRange(array, path, index, Math.min(deleteCount, array.length - index), values, true)
	}

	/** Preserve references on rollback and stable member addresses for semantic undo. */
	private replaceRange(
		array: any[], path: JSONPatchPath, index: number, count: number, values: readonly unknown[], range = false
	) {
		if (count === values.length && values.every((value, i) => sameValue(value, array[index + i]))) {
			return
		}

		let items = values.map(value => {
			this.validateValue(value)
			return clone(value)
		})

		if (items.some(isRecord)) {
			validateMemberIds(array, this.options.identity, index, count, items)
		}

		let removed = array.splice(index, count, ...items)
		this.rollback?.push(() => array.splice(index, items.length, ...removed))

		if (this.undo) {
			let address = this.inversePath(path)

			if (range || count && removed[0] === undefined) {
				this.undo.push({
					type: 'splice', path: address, index,
					deleteCount: items.length, values: clone(removed),
				})
			}
			else if (!items.length) {
				this.undo.push({type: 'insert', path: address, position: index, value: clone(removed[0])})
			}
			else {
				let member = getMember(array, index, this.options.identity)
				
				this.undo.push(count
					? {type: 'set', path: [...address, member], after: clone(removed[0])}
					: {type: 'delete', path: [...address, member]})
			}
		}
		this.changed(array)
	}

	/** Resolve anchors before detaching the moving member. */
	private positioned(array: any[], change: Extract<Change, {type: 'insert' | 'move'}>) {
		let {identity, strict} = this.options
		let index = change.type === 'move' ? findMemberIndex(array, change.member, identity) : -1
		
		if (change.type === 'move' && index < 0) {
			this.invalid('Missing move member')
			return
		}

		let at = resolvePosition(change.position, array, index, strict, identity)
		if (change.type === 'insert') {
			this.replaceRange(array, change.path, at, 0, [change.value])
		}
		else if (index !== at) {
			move(array, index, at)
			this.rollback?.push(() => move(array, at, index))
			
			this.undo?.push({
				type: 'move',
				path: this.inversePath(change.path),
				member: getMember(array, at, identity),
				position: index,
			})

			this.changed(array)
		}
	}

	/** Restore order by permutation, without copying the descendants of any item. */
	private order(array: any[], change: Extract<Change, {type: 'order'}>) {
		let keys = selectors(array, this.options.identity).map(memberKey)
		let indexes = new Map(keys.map((key, index) => [key, index]))
		let order: number[] = []

		for (let member of change.after) {
			let key = 'index' in member ? keys[member.index] : memberKey(member)
			let index = indexes.get(key)

			if (index === undefined) {
				this.invalid('Missing or repeated order member')
				continue
			}

			order.push(index)
			indexes.delete(key)
		}

		for (let index of indexes.values()) {
			order.push(index)
		}

		if (order.every((index, at) => index === at)) {
			return
		}

		let previous = array.slice()

		this.rollback?.push(() => {
			for (let i = 0; i < previous.length; i++) {
				array[i] = previous[i]
			}
		})

		for (let i = 0; i < order.length; i++) {
			array[i] = previous[order[i]]
		}

		if (this.undo) {
			let after: JSONArrayMember[] = []
			let current = selectors(array, this.options.identity)

			for (let i = 0; i < order.length; i++) {
				after[order[i]] = current[i]
			}

			this.undo.push({type: 'order', path: this.inversePath(change.path), after})
		}

		this.changed(array)
	}
}


/** Move a reference within an array without cloning it. */
function move(array: unknown[], from: number, to: number) {
	let [item] = array.splice(from, 1)
	array.splice(to, 0, item)
}

/** Restores original values in reverse order and releases the captured references. */
function restoreReferences(changes: (() => void)[]) {
	while (changes.length) {
		changes.pop()!()
	}
}
