import {getMemberId, memberEquals, pathStartsWith} from './json-patch-member'
import type {
	JSONArrayMember,
	JSONPatch,
	JSONPatchChange,
	JSONPatchOptions,
	JSONPatchPath,
} from './json-patch-common'


/**
 * Remove from earlier changes that a later patch covers and generate a new patch.
 * A partially covered whole-value change is removed because it cannot be split without data.
 */
export function subtractJSONPatch<C extends JSONPatchChange>(
	earlier: readonly C[],
	later: JSONPatch,
	options: JSONPatchOptions = {}
): C[] {
	let result: C[] = []
	let shifted: JSONPatchPath[] = []

	for (let change of earlier) {
		if (later.some(next => covers(change, next, options))
			|| shifted.some(path => dependsOnPosition(change, path))
		) {
			let path = affectedArray(change)
			if (path) {
				shifted.push(path)
			}
		}
		else {
			result.push(change)
		}
	}

	return result
}

/** An omitted member edit can invalidate following indexes and occurrence counts. */
function affectedArray(change: JSONPatchChange): JSONPatchPath | undefined {
	if (change.type === 'delete' || change.type === 'set') {
		return typeof change.path.at(-1) === 'object' ? change.path.slice(0, -1) : undefined
	}
	return change.path
}

/** Check path selectors, move sources, order entries and placement anchors. */
function dependsOnPosition(change: JSONPatchChange, path: JSONPatchPath): boolean {
	if (!samePath(change.path, path)) {
		return usesUnstableMember(change.path, path)
	}

	if (change.type === 'order') {
		return change.after.some(member => !('id' in member))
	}

	if (change.type === 'move' || change.type === 'insert') {
		if (change.type === 'move' && !('id' in change.member)) {
			return true
		}

		let position = change.position
		if (typeof position === 'number') {
			return position > 0
		}

		return !('id' in ('before' in position ? position.before : position.after))
	}

	return change.type === 'splice'
}

/** Decide whether a later operation makes an earlier operation unsafe or redundant. */
function covers(
	earlier: JSONPatchChange,
	later: JSONPatchChange,
	options: JSONPatchOptions
): boolean {
	let array = affectedArray(later)
	if (array && dependsOnPosition(earlier, array)) {
		return true
	}

	// Position-based inverses cannot be safely split after an overlapping array edit.
	if (earlier.type === 'splice') {
		return pathsOverlap(earlier.path, later.path) || usesUnstableMember(earlier.path, later.path)
	}

	if (later.type === 'splice') {
		if (pathStartsWith(earlier.path, later.path)) {
			return true
		}

		// A removal may have deleted and replaced even a previously stable ID.
		return pathStartsWith(later.path, earlier.path) && (later.deleteCount > 0
			|| later.values.some(value => insertedMemberMatches(value, earlier.path, later.path, options)))
	}

	if (later.type === 'set' || later.type === 'delete') {
		if (earlier.type === 'set' || earlier.type === 'delete') {
			return pathsOverlap(earlier.path, later.path)
		}
		else if (pathStartsWith(later.path, earlier.path)) {
			return true
		}
		else if (earlier.type === 'order') {
			return isDirectMemberPath(later.path, earlier.path)
		}
		else if (later.type === 'delete' && isDirectMemberPath(later.path, earlier.path)) {
			let removed = later.path.at(-1) as JSONArrayMember
			let position = earlier.position
			
			if (typeof position === 'object' && memberEquals(removed, 'before' in position ? position.before : position.after)) {
				return true
			}

			return earlier.type === 'move'
				? memberEquals(removed, earlier.member)
				: insertedMemberMatches(earlier.value, later.path, earlier.path, options)
		}

		return false
	}

	if (earlier.type === 'set' || earlier.type === 'delete') {
		if (pathStartsWith(earlier.path, later.path)) {
			return true
		}
		else if (earlier.type === 'delete' && later.type === 'move') {
			return samePath(earlier.path, [...later.path, later.member])
		}
		else if (earlier.type === 'delete' && later.type === 'order') {
			return orderedMemberMatches(earlier.path, later.path, later.after)
		}
		else if (later.type === 'insert') {
			return insertedMemberMatches(later.value, earlier.path, later.path, options)
		}

		return false
	}

	if (earlier.type === 'order' || earlier.type === 'move') {
		return samePath(earlier.path, later.path)
	}

	return false
}

/** Detect a structural operation on an array addressed by an unstable selector. */
function usesUnstableMember(path: JSONPatchPath, arrayPath: JSONPatchPath): boolean {
	if (!pathStartsWith(arrayPath, path) || path.length <= arrayPath.length) {
		return false
	}

	let member = path[arrayPath.length]
	return typeof member !== 'string' && !('id' in member)
}

/** Keep a member that a later order explicitly includes. */
function orderedMemberMatches(
	path: JSONPatchPath,
	arrayPath: JSONPatchPath,
	ordered: JSONArrayMember[]
): boolean {
	if (!isDirectMemberPath(path, arrayPath)) {
		return false
	}

	let member = path.at(-1) as JSONArrayMember
	return ordered.some(each => memberEquals(each, member))
}

/** Match a path to an inserted array member when its identity is available. */
function insertedMemberMatches(
	value: any,
	path: JSONPatchPath,
	arrayPath: JSONPatchPath,
	options: JSONPatchOptions
): boolean {
	if (!pathStartsWith(arrayPath, path) || path.length <= arrayPath.length) {
		return false
	}

	let part = path[arrayPath.length]
	if (typeof part === 'string') {
		return false
	}

	if ('index' in part) {
		return true
	}
	else if ('id' in part) {
		return getMemberId(value, options.identity) === part.id
	}
	else {
		return (value === null || typeof value !== 'object')
			&& Object.is(part.value, value)
	}
}

/** Identify a direct array member beneath the given array path. */
function isDirectMemberPath(path: JSONPatchPath, arrayPath: JSONPatchPath): boolean {
	return path.length === arrayPath.length + 1
		&& pathStartsWith(arrayPath, path)
		&& typeof path.at(-1) !== 'string'
}

/** Check whether two paths address intersecting values. */
function pathsOverlap(first: JSONPatchPath, second: JSONPatchPath): boolean {
	return pathStartsWith(first, second) || pathStartsWith(second, first)
}

/** Compare a whole path using typed array member selectors. */
function samePath(first: JSONPatchPath, second: JSONPatchPath): boolean {
	return first.length === second.length && pathStartsWith(first, second)
}
