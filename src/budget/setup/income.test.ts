import { describe, expect, it } from 'vitest'
import { parseIncome } from './income'

describe('parseIncome : un revenu net par mois, de 0 à 99 999 € (spec du monde Budget, § 5.1 ; l’API, `RevenuDit`)', () => {
  it.each([
    ['2600', 260_000],
    ['2 600', 260_000],
    ['2\u00a0600\u00a0€', 260_000],
    ['2\u202f600 €', 260_000],
    [' 1400€ ', 140_000],
    ['0', 0],
    ['99999', 9_999_900],
    ['2134,56', 213_456],
    ['1 400,5 €', 140_050],
    ['99 999,00', 9_999_900],
  ])('lit « %s » en %i centimes', (text, cents) => {
    expect(parseIncome(text)).toBe(cents)
  })

  it.each(['', '   ', '€', '100000', '-5', '99999,01', '2600,505', ',5', '2600,', '2.600', '12a', 'deux mille', '1e3', '0x10', '2 6 0 0 0 0'])('refuse « %s »', (text) => {
    expect(parseIncome(text)).toBeNull()
  })
})
