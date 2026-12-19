import {isRecord} from './json-patch-common'
import type {JSONArrayMember, JSONArrayPosition, JSONPatchIdentity, JSONPatchPath, JSONPatchPrimitive} from './json-patch-common'


/** Resolve an optional typed ID without applying the fallback to a custom policy. */
export function getMemberId(value: unknown, identity?: JSONPatchIdentity) {
	if (isRecord(value)) {
		let id = identity ? identity(value) : value.id
		if (typeof id === 'string' || typeof id === 'number') {
			return id
		}
	}
	return undefined
}

/** Register a typed identity once per array. */
function registerId(ids: Set<string | number>, id: string | number) {
	if (ids.has(id)) {
		throw new Error('Duplicate array member ID: ' + id)
	}
	ids.add(id)
}

/** Check uniqueness across the retained range and any incoming records. */
export function validateMemberIds(
	array: unknown[],
	identity?: JSONPatchIdentity,
	start = 0,
	count = 0,
	added: unknown[] = []
) {
	let seen = new Set<string | number>()

	/** Validate one retained or incoming ID. */
	function check(value: unknown) {
		let id = getMemberId(value, identity)
		if (id !== undefined) {
			registerId(seen, id)
		}
	}

	for (let i = 0; i < array.length; i++) {
		if (i < start || i >= start + count) {
			check(array[i])
		}
	}

	for (let value of added) {
		check(value)
	}
}

/** Generate selectors in one pass, counting equal primitive values. */
export function selectors(array: any[], identity?: JSONPatchIdentity): JSONArrayMember[] {
	let occurrences = new Map<JSONPatchPrimitive, number>()
	let ids = new Set<string | number>()

	return array.map((value, index) => {
		let id = getMemberId(value, identity)
		if (id !== undefined) {
			registerId(ids, id)
			return {id}
		}

		if (value !== null && typeof value === 'object') {
			return {index}
		}

		let occurrence = occurrences.get(value) ?? 0
		occurrences.set(value, occurrence + 1)

		return {value, occurrence}
	})
}

/** Resolve a selector against the current array. */
export function findMemberIndex(array: any[], member: JSONArrayMember, identity?: JSONPatchIdentity) {
	if ('index' in member) {
		return isArrayIndex(member.index) && member.index < array.length ? member.index : -1
	}

	if ('id' in member) {
		return array.findIndex(value => getMemberId(value, identity) === member.id)
	}

	let occurrence = member.occurrence ?? 0
	return array.findIndex(value => Object.is(member.value, value) && occurrence-- === 0)
}

/** Capture a single current address for an inverse. */
export function getMember(array: any[], index: number, identity?: JSONPatchIdentity): JSONArrayMember {
	let value = array[index]

	let id = getMemberId(value, identity)
	if (id !== undefined) {
		return {id}
	}

	if (value !== null && typeof value === 'object') {
		return {index}
	}

	let occurrence = 0

	for (let i = 0; i < index; i++) {
		if (Object.is(array[i], value)) {
			occurrence++
		}
	}

	return {value, occurrence}
}

/** Compare selectors without allocating encoded keys. */
export function memberEquals(a: JSONArrayMember, b: JSONArrayMember) {
	if ('id' in a) {
		return 'id' in b && a.id === b.id
	}
	else if ('index' in a) {
		return 'index' in b && a.index === b.index
	}
	else {
		return 'value' in b && Object.is(a.value, b.value) && (a.occurrence ?? 0) === (b.occurrence ?? 0)
	}
}

/** Match the initial fields and typed selectors of a path. */
export function pathStartsWith(prefix: JSONPatchPath, path: JSONPatchPath) {
	return prefix.length <= path.length && prefix.every((part, index) => {
		let other = path[index]

		return typeof part === 'string' || typeof other === 'string'
			? part === other
			: memberEquals(part, other)
	})
}

/** Check a zero-based array index or count. */
export function isArrayIndex(value: number) {
	return Number.isInteger(value) && value >= 0
}

/** Numeric positions also allow the tail sentinel. */
export function isPosition(value: number) {
	return value === -1 || isArrayIndex(value)
}

/** Resolve an insertion point after excluding the moving member. */
export function resolvePosition(
	position: JSONArrayPosition,
	array: any[],
	removed: number,
	strict?: boolean,
	identity?: JSONPatchIdentity
) {
	let length = array.length - Number(removed >= 0)

	if (typeof position === 'number') {
		if (!isPosition(position)) {
			throw new RangeError('Array position must be -1 or a nonnegative integer')
		}

		if (strict && position > length) {
			throw new RangeError('Array position exceeds length')
		}

		return position === -1 ? length : Math.min(position, length)
	}

	let anchor = 'before' in position ? position.before : position.after

	let index = findMemberIndex(array, anchor, identity)
	if (index < 0 || index === removed) {
		if (strict) {
			throw new Error('Missing position anchor')
		}
		return length
	}
	
	return index - Number(removed >= 0 && index > removed) + Number('after' in position)
}

/** Encode a typed selector for comparison and permutation lookups. */
export function memberKey(member: JSONArrayMember): string {
	if ('index' in member) {
		return JSON.stringify(['index', member.index])
	}
	else if ('id' in member) {
		return JSON.stringify(['id', typeof member.id, member.id])
	}
	else {
		return JSON.stringify(['value', typeof member.value, member.value, member.occurrence ?? 0])
	}
}
