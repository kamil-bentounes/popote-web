import { describe, expect, it } from 'vitest'
import { formatAmount, formatNumber, formatSignedAmount } from './amount'

// Intl sépare les milliers par une espace fine insécable et pose une espace insécable avant « € ».
const NNBSP = '\u202f'
const NBSP = '\u00a0'

describe('formatAmount', () => {
  it('écrit un montant rond sans centimes', () => {
    expect(formatAmount(29_900)).toBe(`299${NBSP}€`)
  })

  it('écrit les centimes quand il y en a, toujours deux chiffres', () => {
    expect(formatAmount(37_930)).toBe(`379,30${NBSP}€`)
    expect(formatAmount(10_240)).toBe(`102,40${NBSP}€`)
    expect(formatAmount(5)).toBe(`0,05${NBSP}€`)
  })

  it('sépare les milliers', () => {
    expect(formatAmount(123_456_78)).toBe(`123${NNBSP}456,78${NBSP}€`)
  })

  it('écrit zéro, et un montant négatif avec le moins typographique comme les opérations', () => {
    expect(formatAmount(0)).toBe(`0${NBSP}€`)
    expect(formatAmount(-4_200)).toBe(`\u221242${NBSP}€`)
    expect(formatAmount(-346_616)).toBe(`\u22123${NNBSP}466,16${NBSP}€`)
  })

  it('refuse un montant qui n’est pas un nombre entier de centimes', () => {
    expect(() => formatAmount(12.5)).toThrow(RangeError)
    expect(() => formatAmount(Number.NaN)).toThrow(RangeError)
  })
})

describe('formatNumber', () => {
  it('écrit le nombre sans symbole, avec la même règle des centimes', () => {
    expect(formatNumber(26_200)).toBe('262')
    expect(formatNumber(26_240)).toBe('262,40')
    expect(formatNumber(-1_050)).toBe('\u221210,50')
  })
})

describe('formatSignedAmount', () => {
  it('écrit une opération avec son signe et toujours ses centimes : le moins typographique pour un débit, le plus pour un crédit', () => {
    expect(formatSignedAmount(6_340, 'debit')).toBe(`\u221263,40${NBSP}€`)
    expect(formatSignedAmount(69_100, 'credit')).toBe(`+691,00${NBSP}€`)
    expect(formatSignedAmount(123_456_78, 'debit')).toBe(`\u2212123${NNBSP}456,78${NBSP}€`)
  })

  it('refuse un montant qui n’est pas un nombre entier de centimes', () => {
    expect(() => formatSignedAmount(1.5, 'debit')).toThrow(RangeError)
  })
})
