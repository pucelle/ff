import {IntegralLookup} from '../../src'
import {describe, expect, it} from 'vitest'


describe('Test IntegralLookUp', () => {

	it('maps empty and zero integrals to the start in either direction', () => {
		for (let lengths of [[], [0], [0, 0]]) {
			for (let rate of [0, 0.5, 1]) {
				expect(IntegralLookup.lookupXRateByYRate(rate, lengths)).toBe(0)
				expect(IntegralLookup.lookupYRateByXRate(rate, lengths)).toBe(0)
			}
		}
	})

	it('IntegralLookUp', () => {
		expect(IntegralLookup.lookupXRateByYRate(0, [3, 5, 6])).toEqual(0)
		expect(IntegralLookup.lookupXRateByYRate(1, [3, 5, 6])).toEqual(1)
		expect(IntegralLookup.lookupXRateByYRate(0.5, [3, 5, 6])).toEqual(1/3)
		expect(IntegralLookup.lookupXRateByYRate(2/3, [3, 5, 6])).toEqual(0.5)

		expect(IntegralLookup.lookupYRateByXRate(0, [3, 5, 6])).toEqual(0)
		expect(IntegralLookup.lookupYRateByXRate(1, [3, 5, 6])).toEqual(1)
		expect(IntegralLookup.lookupYRateByXRate(0.5, [3, 5, 6])).toEqual(2/3)
	})
})