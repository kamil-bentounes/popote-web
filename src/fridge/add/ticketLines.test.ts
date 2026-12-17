import { describe, expect, it } from 'vitest'
import { numberOf } from './ticketLines'

describe('numberOf', () => {
  it.each([
    ['1000', 1000],
    ['1,5', 1.5],
    ['1.5', 1.5],
    [' 42 ', 42],
    // L'appli écrit elle-même « 1 000 » (avec une espace fine insécable) : recopié, il se lit.
    ['1 000', 1000],
    ['1\u202f000', 1000],
    ['1\u00a0000', 1000],
    ['12 345 678', 12345678],
    ['1 000,5', 1000.5],
  ])('lit « %s » comme %d', (text, value) => {
    expect(numberOf(text)).toBe(value)
  })

  it.each(['', 'abc', '1,', ',5', '-1', '1e3', '10 00', '1 0000', '1  000', '1 000 1 000', '1,000,5'])('refuse « %s »', (text) => {
    expect(numberOf(text)).toBeNull()
  })
})
