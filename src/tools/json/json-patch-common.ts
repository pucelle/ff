import {deepClone} from '../../utils/object-utils'


/** Values supported in a JSON array, including explicit undefined in local data. */
export type JSONPatchPrimitive = string | number | boolean | null | undefined

/**
 * Locate an array member by typed value, typed ID, or current index.
 *
 * `occurrence` is the zero-based count of an identical primitive value. Object IDs must be unique within an array.
 * For [1, 1, 2], the two 1s are addressed as {value: 1, occurrence: 0} and {value: 1, occurrence: 1}.
 */
export type JSONArrayMember =
	| {readonly value: JSONPatchPrimitive, readonly occurrence?: number}
	| {readonly id: string | number}
	| {readonly index: number}

/** Field names and current array member selectors. */
export type JSONPatchPath = readonly (string | JSONArrayMember)[]

/** A nonnegative index positions an item; 0 is head and -1 is tail. */
export type JSONArrayPosition =
	| number
	| {readonly before: JSONArrayMember}
	| {readonly after: JSONArrayMember}

/** A set of changes to JSON-like data. */
export type JSONPatch = JSONPatchChange[]


/** Each operation resolves its selectors against the preceding operation's result. */
export type JSONPatchChange =
	| {type: 'set', path: JSONPatchPath, after: any}
	| {type: 'delete', path: JSONPatchPath}
	| {type: 'order', path: JSONPatchPath, after: JSONArrayMember[]}
	| {type: 'insert', path: JSONPatchPath, value: any, position: JSONArrayPosition}
	| {type: 'move', path: JSONPatchPath, member: JSONArrayMember, position: JSONArrayPosition}
	| {type: 'splice', path: JSONPatchPath, index: number, deleteCount: number, values: readonly unknown[]}


/** The resulting data and patches that restore its previous state. */
export interface JSONPatchApplyResult<T> {
	/** The possibly replaced root value. */
	data: T

	/** Apply these patches to restore the state before this application. */
	undo: JSONPatch

	/** Restores the original references once, before any subsequent edits. */
	rollback?: () => void
}

/** Optional application-specific identity for object members. */
export type JSONPatchIdentity = (item: Record<string, any>) => string | number | undefined

/** Shared policy for addressing array members. */
export interface JSONPatchOptions {

	/** Defaults to the object's id field. */
	identity?: JSONPatchIdentity
}

/** Options for applying a patch. */
export interface JSONPatchApplyOptions extends JSONPatchOptions {

	/** Generate inverse changes during application. Defaults to true. */
	generateUndo?: boolean

	/** Reject invalid targets and roll back the entire batch before notifying listeners. */
	strict?: boolean

	/** Retains the rollback of a successful strict application for an enclosing transaction. */
	retainRollback?: boolean

	/**
	 * Provide the final edited ancestors when a destination lacks an edited container.
	 * E.g., a patch edits parent.value but the current data has parent: null,
	 * source: {parent: {value: 2}} lets apply restore parent and continue.
	 */
	source?: unknown

	/** Notify after changing an object or array. */
	onChange?: (target: object, key: string) => void
}

/** Collection matching policy for comparing object members. */
export interface JSONPatchCompareOptions extends JSONPatchOptions {

	/**
	 * Detect changes at any depth. Emit replacement patches no deeper than this depth.
	 * The root is depth 0.
	 */
	maxDepth?: number
}


/** Clone a value owned by a patch. */
export function clone<T>(value: T): T {
	return deepClone(value, Infinity)
}

/** JSON records exclude arrays. */
export function isRecord(value: unknown): value is Record<string, any> {
	return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** Undefined object fields are absent. Array slots retain their positions. */
export function sameValue(a: any, b: any): boolean {
	if (Object.is(a, b)) {
		return true
	}

	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((value, index) => sameValue(value, b[index]))
	}
	else if (isRecord(a) && isRecord(b)) {
		let keysA = Object.keys(a).filter(key => a[key] !== undefined)
		let keysB = Object.keys(b).filter(key => b[key] !== undefined)

		return keysA.length === keysB.length
			&& keysA.every(key => b[key] !== undefined && sameValue(a[key], b[key]))
	}

	return false
}

/** Container kind changes can require a complete ancestor from the source. */
export function sameContainer(a: unknown, b: unknown): boolean {
	return isRecord(a) && isRecord(b) || Array.isArray(a) && Array.isArray(b)
}
