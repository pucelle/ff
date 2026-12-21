import {Matrix, Direction, BoxOffsets, Size, Box, LineSegment, Point} from '../../src'
import {describe, expect, it} from 'vitest'


describe('Test Box', () => {
	
	it('accumulates transformed extents with the same empty and alias semantics as unionSelf', () => {
		let input = new Box(-2, 4, 7, 3)
		for (let matrix of [Matrix.i(), Matrix.zero(), Matrix.i().scale(-2, 3), new Matrix(2, 1, -3, -4, 6, 8)]) {
			for (let source of [input, new Box(1, 5, 0, 2), new Box(-4, 0, 2, 0), new Box(3, 4, -3, -2)]) {
				let original = source.clone()
				let expected = Box.fromCoords(
					matrix.transformPoint({x: source.x, y: source.y}),
					matrix.transformPoint({x: source.right, y: source.y}),
					matrix.transformPoint({x: source.x, y: source.bottom}),
					matrix.transformPoint({x: source.right, y: source.bottom}),
				)!
				expect(source.transform(matrix)).toEqual(expected)
				for (let start of [Box.empty(), new Box(3, 4, 6, 5)]) {
					let result = start.clone()
					expect(result.unionTransformedBoxSelf(source, matrix)).toBe(result)
					expect(result).toEqual(start.union(expected))
				}
				expect(source).toEqual(original)
				let alias = source.clone()
				expect(alias.unionTransformedBoxSelf(alias, matrix)).toEqual(source.union(expected))
			}
		}
	})

	it('Box Static', () => {
		expect(Box.fromCoords({x: 0, y: 0}, {x: 10, y: 10})).toEqual(new Box(0, 0, 10, 10))
		expect(Box.fromUnion(new Box(0, 0, 10, 10), new Box(10, 10, 10, 10))).toEqual(new Box(0, 0, 20, 20))
	})

	
	it('Box properties', () => {
		let b = new Box(0, 0, 10, 10)
		expect(b.left).toEqual(0)
		expect(b.top).toEqual(0)
		expect(b.right).toEqual(10)
		expect(b.bottom).toEqual(10)
		expect(b.center).toEqual(new Point(5, 5))
		expect(b.centerX).toEqual(5)
		expect(b.centerY).toEqual(5)
		expect(b.topLeft).toEqual(new Point(0, 0))
		expect(b.topRight).toEqual(new Point(10, 0))
		expect(b.bottomLeft).toEqual(new Point(0, 10))
		expect(b.bottomRight).toEqual(new Point(10, 10))
		expect(b.area).toEqual(100)
		expect(b.empty).toEqual(false)

		expect(b.edges()).toEqual([
			LineSegment.fromPoints(b.topLeft, b.topRight),
			LineSegment.fromPoints(b.topRight, b.bottomRight),
			LineSegment.fromPoints(b.bottomRight, b.bottomLeft),
			LineSegment.fromPoints(b.bottomLeft, b.topLeft),
		])

		expect(b.size()).toEqual(new Size(10, 10))
		expect(b.paddingTo(new Box(1, 1, 8, 8))).toEqual(new BoxOffsets(1))
		expect(b.union(new Box(1, 1, 10, 10))).toEqual(new Box(0, 0, 11, 11))
		expect(b.intersect(new Box(1, 1, 10, 10))).toEqual(new Box(1, 1, 9, 9))
		expect(b.difference(new Box(0, 1, 10, 10))).toEqual(new Box(0, 0, 10, 1))
		expect(b.unionAtHV(new Box(-1, -1, 12, 12), 'horizontal')).toEqual(new Box(-1, 0, 12, 10))
		expect(b.unionAtHV(new Box(-1, -1, 12, 12), 'vertical')).toEqual(new Box(0, -1, 10, 12))
		expect(b.unionAt(new Box(-1, -1, 12, 12), Direction.Top)).toEqual(new Box(0, -1, 10, 11))
		expect(b.unionAt(new Box(-1, -1, 12, 12), Direction.Left)).toEqual(new Box(-1, 0, 11, 10))
		expect(b.expand(1)).toEqual(new Box(-1, -1, 12, 12))
		expect(b.expandByBoxOffsets(new BoxOffsets(1))).toEqual(new Box(-1, -1, 12, 12))

		b.set(0, 0, 20, 20)
		expect(b.area).toEqual(400)

		b.copyFrom(new Box(0, 0, 30, 30))
		expect(b.area).toEqual(900)

		b.reset()
		expect(b.empty).toEqual(true)
	})
})