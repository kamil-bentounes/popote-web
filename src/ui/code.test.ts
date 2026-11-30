import { describe, expect, it } from 'vitest'
import { nettoieLeCode } from './code'

describe('nettoieLeCode', () => {
  it.each([
    ['482 913', '482913'],
    ['482-913', '482913'],
    ['48a2', '482'],
    ['1234567', '123456'],
    ['', ''],
    ['abc', ''],
    ['٤٨٢', ''],
    ['４８２', ''],
    [' 4 8 2 9 1 3 ', '482913'],
  ])('« %s » devient « %s »', (saisi, attendu) => {
    expect(nettoieLeCode(saisi, 6)).toBe(attendu)
  })

  it('tronque après le nettoyage, non avant : « 482 913 » garde ses six chiffres', () => {
    expect(nettoieLeCode('482 913', 6)).toBe('482913')
    expect(nettoieLeCode('12 34 56 78', 6)).toBe('123456')
  })

  it('suit la longueur demandée', () => {
    expect(nettoieLeCode('123456', 4)).toBe('1234')
    expect(nettoieLeCode('12', 4)).toBe('12')
  })

  it.each([0, -1, 1.5, Number.NaN])('refuse la longueur %s', (longueur) => {
    expect(() => nettoieLeCode('123', longueur)).toThrow(RangeError)
  })
})
