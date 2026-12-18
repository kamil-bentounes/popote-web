import { describe, expect, it } from 'vitest'
import { fits, parseNumber, QUANTITY } from './numbers'

describe('parseNumber', () => {
  it.each([
    ['1,5', 1.5],
    ['2.5', 2.5],
    ['1/2', 0.5],
    [' 3 / 4 ', 0.75],
    ['1 1/2', 1.5],
  ])('lit « %s » comme %d', (text, value) => {
    expect(parseNumber(text)).toBe(value)
  })

  // « 1e3 » se lisait 1 000 pièces (verif-monde-recettes, tour 10) : un nombre de cuisine s'écrit en chiffres.
  it.each(['', '  ', 'un demi', '1/', '/2', '1 1/2/3', '1,5/2', '1e3', '0x10', 'Infinity', '1,5,2'])('« %s » n’est pas un nombre', (text) => {
    expect(parseNumber(text)).toBeNaN()
  })

  it('une fraction sur zéro n’entre dans aucune borne', () => {
    expect(fits(parseNumber('1/0'), QUANTITY)).toBe(false)
    expect(fits(parseNumber('0/0'), QUANTITY)).toBe(false)
  })
})
