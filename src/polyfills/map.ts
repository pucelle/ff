import {groupToMap} from '../utils/list-utils'


// Older Safari versions lack the static grouping method.
if (!Map.groupBy) {
	Object.defineProperty(Map, 'groupBy', {
		value: groupBy,
		configurable: true,
		writable: true,
	})
}


/** Keep each original item in the group selected by its key and iteration index. */
function groupBy<K, T>(items: Iterable<T>, keySelector: (item: T, index: number) => K): Map<K, T[]> {
	if (typeof keySelector !== 'function') {
		throw new TypeError('Map.groupBy requires a callback')
	}

	return groupToMap(items, (item, index) => [keySelector(item, index), item])
}
