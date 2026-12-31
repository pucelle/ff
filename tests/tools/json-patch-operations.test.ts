import {describe, expect, it, vi} from 'vitest'
import {JSONPatcher, compactJSONPatch, composeJSONPatch} from '../../src/tools/json'
import type {JSONPatch} from '../../src/tools/json'


describe('Incremental inverse generation', () => {
	it('does not read an unrelated branch to produce undo', () => {
		let data = {
			title: 'a',
			get descendants(): never {
				throw new Error('unrelated read')
			},
		}
		let patch = new JSONPatcher().set(['title'], 'b').toPatch()
		let result = JSONPatcher.apply(data, patch, {strict: true})
		expect(result.undo).toEqual([{type: 'set', path: ['title'], after: 'a'}])
		expect(JSONPatcher.apply(data, result.undo).data.title).toBe('a')
	})

	it('returns no inverses for no-ops or when generation is disabled', () => {
		let data = {a: 1, items: [1, 2]}
		let patch = new JSONPatcher().set(['a'], 1).move(['items'], {value: 1}, 0).toPatch()
		expect(JSONPatcher.apply(data, patch).undo).toEqual([])
		let write = new JSONPatcher().set(['a'], 2).splice(['items'], 0, 1, [3]).toPatch()
		expect(JSONPatcher.apply(data, write, {generateUndo: false})).toEqual({
			data: {a: 2, items: [3, 2]},
			undo: [],
		})
	})

	it('restores nested fields through index shifts and a changed custom ID', () => {
		let data = [{key: 'a', score: 0}, {score: 1}]
		let original = structuredClone(data)
		let identity = (item: Record<string, any>) => item.key
		let patch = new JSONPatcher()
			.insert([], {score: 3}, 0)
			.set([{index: 1}, 'score'], 2)
			.set([{id: 'a'}, 'key'], 'b')
			.toPatch()

		let {undo} = JSONPatcher.apply(data, patch, {identity, strict: true})
		expect(data).toEqual([{score: 3}, {key: 'b', score: 2}, {score: 1}])
		JSONPatcher.apply(data, undo, {identity, strict: true})
		expect(data).toEqual(original)
	})

	it('uses move and order inverses without replacing member references', () => {
		let a = {id: 1}
		let b = {id: 2}
		let data = [a, b, 1, 1]
		let patch = new JSONPatcher()
			.move([], {id: 1}, -1)
			.reorder([], [{value: 1, occurrence: 1}, {id: 1}])
			.toPatch()
		let {undo} = JSONPatcher.apply(data, patch)
		expect(undo.map(change => change.type)).toEqual(['order', 'move'])
		JSONPatcher.apply(data, undo, {strict: true})
		expect(data[0]).toBe(a)
		expect(data[1]).toBe(b)
	})

	it('restores replaced roots and source-recovered containers', () => {
		let data = {a: null}
		let patch = new JSONPatcher().set(['a', 'x'], 2).set([], {b: true}).toPatch()
		let result = JSONPatcher.apply(data, patch, {source: {a: {x: 1}}, strict: true})
		expect(result.data).toEqual({b: true})
		expect(JSONPatcher.apply(result.data, result.undo, {strict: true}).data).toEqual({a: null})
	})
})


describe('Strict patch application', () => {
	it.each([true, false])('restores original references and suppresses notifications, generateUndo=%s', generateUndo => {
		let a = {id: 'a', nested: {x: 1}}
		let b = {id: 'b'}
		let data = {items: [a, b], value: null}
		let onChange = vi.fn()
		let patch = new JSONPatcher()
			.set(['value', 'x'], 3)
			.set(['items', {id: 'a'}, 'nested', 'x'], 2)
			.move(['items'], {id: 'b'}, 0)
			.splice(['items'], 1, 1, [{id: 'c'}])
			.reorder(['items'], [{id: 'c'}])
			.delete(['absent'])
			.toPatch()

		expect(() => JSONPatcher.apply(data, patch, {
			source: {value: {x: 0}},
			strict: true,
			generateUndo,
			onChange,
		})).toThrow(/Missing/)
		expect(data.items[0]).toBe(a)
		expect(data.items[1]).toBe(b)
		expect(a.nested.x).toBe(1)
		expect(data.value).toBeNull()
		expect(onChange).not.toHaveBeenCalled()
	})

	it('rejects malformed operations, duplicate IDs and invalid anchors without partial writes', () => {
		let failures: JSONPatch = [
			{type: 'delete', path: ['items', {id: 5}]},
			{type: 'set', path: ['missing', 'x'], after: 1},
			{type: 'set', path: ['items', {id: 2}, 'id'], after: 1},
			{type: 'move', path: ['items'], member: {id: 9}, position: 0},
			{type: 'insert', path: ['items'], value: 0, position: {after: {id: 9}}},
			{type: 'insert', path: ['items'], value: 0, position: 4},
			{type: 'order', path: ['items'], after: [{id: 2}, {id: 2}]},
			{type: 'splice', path: ['items'], index: 1, deleteCount: 2, values: []},
			{type: 'splice', path: ['items'], index: 0, deleteCount: 0, values: [{id: 1}]},
			{type: 'set', path: ['items']} as unknown as JSONPatch[number],
			{type: 'delete', path: ['items', {index: -1}]},
			{type: 'insert', path: ['items'], value: 4, position: {before: {id: 1}, after: {id: 2}}},
			{type: 'unknown', path: ['items']} as unknown as JSONPatch[number],
		]

		for (let failure of failures) {
			let data = {items: [{id: 1}, {id: 2}]}
			let original = structuredClone(data)
			let patch = new JSONPatcher().set(['started'], true).toPatch()
			expect(() => JSONPatcher.apply(data, [...patch, failure], {strict: true})).toThrow()
			expect(data).toEqual(original)
		}
	})

	it('notifies only after the whole batch is visible', () => {
		let data = {x: 0, y: 0}
		let seen: number[] = []
		let patch = new JSONPatcher().set(['x'], 1).set(['y'], 2).toPatch()
		JSONPatcher.apply(data, patch, {strict: true, onChange: () => seen.push(data.x + data.y)})
		expect(seen).toEqual([3, 3])
	})
})


describe('Patch composition, compaction and subtraction', () => {
	it('resolves current indexes identically within and across batches', () => {
		let first = new JSONPatcher().insert([], {x: 0}, 0).set([{index: 0}, 'x'], 3).toPatch()
		let second = new JSONPatcher().set([{index: 0}, 'x'], 4).toPatch()
		let patch = JSONPatcher.compose(first, second)
		expect(composeJSONPatch(first, second)).toEqual(patch)
		let result = JSONPatcher.apply([{x: 1}], JSON.parse(JSON.stringify(patch)))
		expect(result.data).toEqual([{x: 4}, {x: 1}])
		expect(JSONPatcher.apply(result.data, result.undo).data).toEqual([{x: 1}])
		expect(patch).toEqual([...first, ...second])
		expect(JSONPatcher.apply([{x: 1}], first).data).toEqual([{x: 3}, {x: 1}])
	})

	it('compacts sibling writes without crossing parent or array edits', () => {
		let patch = new JSONPatcher()
			.set(['x'], 1).set(['y'], 2).set(['x'], 3)
			.set(['style', 'color'], 'red').set(['style'], {}).set(['style', 'color'], 'blue')
			.splice(['tags'], 0, 0, ['a']).set(['x'], 4)
			.toPatch()
		let compact = compactJSONPatch(patch)
		expect(compact).toHaveLength(7)
		expect(JSONPatcher.compact(patch)).toEqual(compact)
		expect(JSONPatcher.apply({style: {}, tags: []}, compact).data)
			.toEqual(JSONPatcher.apply({style: {}, tags: []}, patch).data)
		expect(patch[0]).toMatchObject({after: 1})
	})

	it('retains independent edits and protects positional inverses from later splices', () => {
		let earlier = new JSONPatcher()
			.set(['items', {id: 1}, 'x'], 0)
			.set(['items', {index: 0}, 'x'], 0)
			.move(['items'], {id: 1}, -1)
			.splice(['items'], 0, 1)
			.set(['other'], true)
			.toPatch()
		let later = new JSONPatcher().splice(['items'], 0, 0, [{id: 2}]).toPatch()
		expect(JSONPatcher.subtract(earlier, later)).toEqual([earlier[0], earlier[4]])
		expect(JSONPatcher.subtract(later, earlier)).toEqual([])
	})

	it('splices snapshots, preserving retained members and undoing only the edited range', () => {
		let values = [{id: 3}]
		let kept = {id: 2}
		let data = [{id: 1}, kept]
		let builder = new JSONPatcher().splice([], 0, 1, values)
		values[0].id = 4
		let {undo} = JSONPatcher.apply(data, builder.toPatch())
		expect(data).toEqual([{id: 3}, kept])
		expect(undo).toEqual([{type: 'splice', path: [], index: 0, deleteCount: 1, values: [{id: 1}]}])
		JSONPatcher.apply(data, undo)
		expect(data[1]).toBe(kept)
	})
})


describe('Seeded patch round trips', () => {
	it('round trips mixed ID, anonymous and repeated members with nested edits', () => {
		let seed = 789

		/** Generate arrays with a mix of stable and positional selectors. */
		function sample() {
			let values: unknown[] = []
			for (let id = 0; id < 12; id++) {
				seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
				let score = seed % 3
				let item = [score, {id, score}, {score}, [score], {id: String(id), score}, undefined, null][seed % 7]
				values.splice(seed % (values.length + 1), 0, item)
			}

			return values
		}

		for (let trial = 0; trial < 160; trial++) {
			let before = sample()
			let after = sample()
			let patch = JSONPatcher.compare(before, after)
			let {data, undo} = JSONPatcher.apply(structuredClone(before), patch, {strict: true})
			expect(data).toStrictEqual(after)
			expect(JSONPatcher.apply(data, undo, {strict: true}).data).toStrictEqual(before)
		}
	})

	it('matches independent array operations and reverses their composition', () => {
		let seed = 31217

		/** Deterministic choices for reproducible failures. */
		function pick(limit: number): number {
			seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
			return Math.floor(seed / 4294967296 * limit)
		}

		for (let trial = 0; trial < 150; trial++) {
			let before = Array.from({length: pick(8)}, () => pick(4))
			let expected = before.slice()
			let batches: JSONPatch[] = []
			for (let step = 0; step < 15; step++) {
				let builder = new JSONPatcher()
				let index = pick(expected.length)
				let value = expected[index]
				let occurrence = expected.slice(0, index).filter(item => item === value).length
				let member = {value, occurrence}
				let action = pick(5)
				if (!expected.length || action === 0) {
					let at = pick(expected.length + 1)
					let items = Array.from({length: pick(4)}, () => pick(4))
					let count = pick(expected.length - at + 1)
					builder.splice([], at, count, items)
					expected.splice(at, count, ...items)
				}
				else if (action === 1) {
					let at = pick(expected.length)
					builder.move([], member, at)
					expected.splice(at, 0, ...expected.splice(index, 1))
				}
				else if (action === 2) {
					builder.delete([member])
					expected.splice(index, 1)
				}
				else if (action === 3) {
					let next = pick(4)
					builder.set([member], next)
					expected[index] = next
				}
				else {
					let next = pick(4)
					builder.insert([], next, index)
					expected.splice(index, 0, next)
				}

				batches.push(builder.toPatch())
			}

			let patch = JSONPatcher.compose(...batches)
			expect(patch).toEqual(batches.flat())
			for (let changes of [patch, JSONPatcher.compact(patch), JSONPatcher.compare(before, expected)]) {
				let {data, undo} = JSONPatcher.apply(before.slice(), changes, {strict: true})
				expect(data).toEqual(expected)
				let redo = JSONPatcher.apply(data, undo, {strict: true}).undo
				expect(data).toEqual(before)
				expect(JSONPatcher.apply(data, redo, {strict: true}).data).toEqual(expected)
			}
		}
	})
})


describe('Current array selectors', () => {
	it('resolves repeated deletes and anchors against the current indexes', () => {
		let patch = new JSONPatcher()
			.delete([{index: 0}])
			.delete([{index: 0}])
			.insert([], 'a', {before: {index: 0}})
			.move([], {index: 1}, {before: {index: 0}})
			.reorder([], [{index: 1}, {id: 3}])
			.toPatch()
		let initial = [1, 2, {id: 3}]
		let {data, undo} = JSONPatcher.apply(initial.slice(), patch, {strict: true})
		expect(data).toEqual(['a', {id: 3}])
		expect(JSONPatcher.apply(data, undo, {strict: true}).data).toEqual(initial)
	})

	it('renumbers duplicate occurrences after each removal', () => {
		let patch = new JSONPatcher().delete([{value: 1}]).delete([{value: 1}]).toPatch()
		expect(JSONPatcher.apply([1, 2, 1], patch, {strict: true}).data).toEqual([2])
	})

	it('drops positional dependencies after removing an earlier insertion', () => {
		let patch = new JSONPatcher()
			.insert([], {id: 1}, 0)
			.set([{index: 1}, 'value'], 2)
			.set([{id: 2}, 'value'], 3)
			.toPatch()
		let later = new JSONPatcher().delete([{id: 1}]).toPatch()
		expect(JSONPatcher.subtract(patch, later)).toEqual([patch[2]])
	})
})


describe('Patch invariants', () => {
	it('recovers a complete source array only once across multiple inserts', () => {
		let source = {tags: ['x', 'y', 'z']}
		let patch = JSONPatcher.compare({tags: ['x']}, source)
		let result = JSONPatcher.apply({tags: null}, patch, {source, strict: true})
		expect(result.data).toEqual(source)
		expect(result.undo).toHaveLength(1)
		expect(JSONPatcher.apply(result.data, result.undo).data).toEqual({tags: null})
	})

	it('distinguishes explicit undefined slots from missing array members', () => {
		let before = [undefined, 1]
		let patch = new JSONPatcher().splice([], 0, 1).toPatch()
		let result = JSONPatcher.apply(before.slice(), patch, {strict: true})
		expect(JSONPatcher.apply(result.data, result.undo).data).toStrictEqual(before)
		expect(JSONPatcher.compare(before, [1], {maxDepth: 0})).toHaveLength(1)
	})

	it('drops placement operations with deleted anchors', () => {
		let earlier = new JSONPatcher()
			.insert([], {id: 'a'}, {before: {id: 'b'}})
			.move([], {id: 'c'}, {after: {id: 'b'}})
			.toPatch()
		let later = new JSONPatcher().delete([{id: 'b'}]).toPatch()
		expect(JSONPatcher.subtract(earlier, later)).toEqual([])
	})

	it('snapshots paths and placement anchors at registration', () => {
		let path = ['items']
		let member = {id: 1}
		let builder = new JSONPatcher().move(path, member, {after: {id: 2}})
		path[0] = 'other'
		member.id = 3
		expect(builder.toPatch()[0]).toMatchObject({path: ['items'], member: {id: 1}})
	})

	it('keeps references and suppresses notifications for equal replacements', () => {
		let item = {id: 1}
		let data = {item, rows: [item]}
		let onChange = vi.fn()
		let patch = new JSONPatcher()
			.set(['item'], item)
			.set(['rows', {id: 1}], item)
			.splice(['rows'], 0, 1, [item])
			.toPatch()
		expect(JSONPatcher.apply(data, patch, {onChange}).undo).toEqual([])
		expect(data.item).toBe(item)
		expect(data.rows[0]).toBe(item)
		expect(onChange).not.toHaveBeenCalled()
	})
})

it('retains original references for an outer rollback independently of undo', () => {
	let before = {x: 1}
	let data = {rows: [before]}
	let patch = new JSONPatcher().splice(['rows'], 0, 1, [{x: 2}]).toPatch()
	let result = JSONPatcher.apply(data, patch, {strict: true, retainRollback: true, generateUndo: false})
	expect(result.undo).toEqual([])
	result.rollback!()
	expect(data.rows[0]).toBe(before)
})
