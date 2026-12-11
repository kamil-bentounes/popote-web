import { describe, expect, it } from 'vitest'
import { formatAmount, formatNumber } from './amount'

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

  it('écrit zéro et un montant négatif', () => {
    expect(formatAmount(0)).toBe(`0${NBSP}€`)
    expect(formatAmount(-4_200)).toBe(`-42${NBSP}€`)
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
  })
})
