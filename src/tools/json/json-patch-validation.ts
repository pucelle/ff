import {isArrayIndex, isPosition} from './json-patch-member'
import {isRecord} from './json-patch-common'
import type {JSONPatch, JSONArrayMember} from './json-patch-common'


/** Validate wire syntax before resolving targets in the evolving document. */
export function validateJSONPatch(patch: JSONPatch) {
	for (let change of patch) {
		if (!Array.isArray(change.path)) {
			throw new TypeError('Invalid patch path')
		}

		for (let part of change.path) {
			if (typeof part !== 'string') {
				validateMember(part)
			}
			else if (part === '__proto__') {
				throw new TypeError('Invalid patch field')
			}
		}

		switch (change.type) {
			case 'set':
				if (!Object.hasOwn(change, 'after')) {
					throw new TypeError('Missing set value')
				}
				break

			case 'delete':
				break

			case 'splice':
				if (!Array.isArray(change.values)
					|| !isArrayIndex(change.index) || !isArrayIndex(change.deleteCount)
				) {
					throw new RangeError('Invalid splice operation')
				}
				break

			case 'order':
				if (!Array.isArray(change.after)) {
					throw new TypeError('Missing order members')
				}
				change.after.forEach(validateMember)
				break

			case 'move':
			case 'insert':
				if (change.type === 'move') {
					validateMember(change.member)
				}
				else if (!Object.hasOwn(change, 'value')) {
					throw new TypeError('Missing insert value')
				}

				let position = change.position
				if (typeof position === 'number') {
					if (!isPosition(position)) {
						throw new RangeError('Invalid array position')
					}
				}
				else if (isRecord(position) && ('before' in position) !== ('after' in position)) {
					validateMember('before' in position ? position.before : position.after)
				}
				else {
					throw new TypeError('Invalid array position')
				}
				break

			default:
				throw new TypeError('Unsupported patch operation')
		}
	}
}

/** Disallow ambiguous selectors and invalid numeric positions. */
function validateMember(member: JSONArrayMember) {
	if (isRecord(member) && Number('id' in member) + Number('index' in member) + Number('value' in member) === 1) {
		if ('id' in member && (typeof member.id === 'string' || Number.isFinite(member.id))) {
			return
		}

		if ('index' in member && isArrayIndex(member.index)) {
			return
		}

		if ('value' in member && (member.value == null || typeof member.value === 'string'
			|| typeof member.value === 'boolean' || Number.isFinite(member.value))
		) {
			if (member.occurrence === undefined || isArrayIndex(member.occurrence)) {
				return
			}
		}
	}

	throw new TypeError('Invalid array selector')
}
