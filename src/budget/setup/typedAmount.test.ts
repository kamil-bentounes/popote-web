import { describe, expect, it } from 'vitest'
import { parseCharge, parseIncome } from './typedAmount'

describe('parseIncome : un revenu net par mois, en euros entiers, de 0 à 99 999 € (spec du monde Budget, § 5.1 ; l’API, `RevenuDit`)', () => {
  it.each([
    ['2600', 260_000],
    ['2 600', 260_000],
    ['2\u00a0600\u00a0€', 260_000],
    ['2\u202f600 €', 260_000],
    [' 1400€ ', 140_000],
    ['0', 0],
    ['99999', 9_999_900],
    ['2 134,00', 213_400],
    ['1 400,0 €', 140_000],
    ['99 999,00', 9_999_900],
  ])('lit « %s » en %i centimes', (text, cents) => {
    expect(parseIncome(text)).toBe(cents)
  })

  it.each(['', '   ', '€', '100000', '-5', '99999,01', '2 600,50', '2134,56', '1 400,5 €', '0,01', '2600,505', ',5', '2600,', '2.600', '12a', 'deux mille', '1e3', '0x10', '2 6 0 0 0 0'])('refuse « %s »', (text) => {
    expect(parseIncome(text)).toBeNull()
  })
})

describe('parseCharge : le montant d’une charge, de 0,01 à 99 999 € (§ 5.2 ; l’API, `ChargeDite`)', () => {
  it.each([
    ['0,01', 1],
    ['60', 6_000],
    ['62,50', 6_250],
    ['60\u00a0€', 6_000],
    ['99\u202f999', 9_999_900],
  ])('lit « %s » en %i centimes', (text, cents) => {
    expect(parseCharge(text)).toBe(cents)
  })

  it.each(['0', '0,00', '-5', '100 000', '99 999,01', 'soixante', '12,345', ''])('refuse « %s »', (text) => {
    expect(parseCharge(text)).toBeNull()
  })
})
