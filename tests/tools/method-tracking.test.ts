import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {expect, it} from 'vitest'


/** Verify what consumers see through the published geometry and collection declarations. */
it('compiles method dependencies at the caller without instrumenting ff-kit implementations', () => {
	let dir = mkdtempSync(resolve('.method-tracking-'))
	try {
		writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({
			compilerOptions: {
				target: 'ES2024',
				module: 'ESNext',
				moduleResolution: 'Bundler',
				strict: true,
				skipLibCheck: true,
				outDir: 'out',
			},
			files: ['consumer.ts'],
		}))

		writeFileSync(join(dir, 'consumer.ts'), `
			import type {Observed, UnObserved} from 'lupos'
			import type {Matrix, ListMap, LineSegment} from '../out'

			export function read(matrix: Observed<Matrix>, map: Observed<ListMap<number, string>>) {
				return [matrix.toJSON(), map.get(0)]
			}

			export function edit(matrix: Observed<Matrix>, map: Observed<ListMap<number, string>>) {
				matrix.translateSelf(1, 2)
				map.add(0, 'a')
			}

			export function intersect(line: Observed<LineSegment>, other: UnObserved<LineSegment>) {
				return line.intersect(other)
			}
		`)

		let compiler = resolve('node_modules/lupos/cli/bin/luc')
		let result = spawnSync(process.execPath, [compiler], {cwd: dir, encoding: 'utf8'})
		expect(result.status, result.stdout + result.stderr).toBe(0)

		let output = readFileSync(join(dir, 'out/consumer.js'), 'utf8')
		for (let name of ['matrix', 'map']) {
			expect(output).toContain(`trackGetOne(${name}, "")`)
			expect(output).toContain(`trackSetOne(${name}, "")`)
		}

		expect(output).toContain('trackGetOne(line, "")')
		expect(output).not.toContain('trackSetOne(line')
		expect(output).not.toContain('trackGetOne(other')
		for (let file of ['math/matrix', 'structs/map']) {
			let implementation = readFileSync(resolve('out', file + '.js'), 'utf8')
			expect(implementation).not.toMatch(/trackGet|trackSet|__esDecorate/)
		}
	}
	finally {
		rmSync(dir, {recursive: true, force: true})
	}
}, 30000)
