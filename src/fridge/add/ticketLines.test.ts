import { describe, expect, it } from 'vitest'
import { fridge } from '../../textes/fridge'
import { blankLine, errorsOf, numberOf, type ChangeLine } from './ticketLines'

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

describe('errorsOf', () => {
  const errors = fridge.add.error
  const product = (quantity: string) => errorsOf({ ...blankLine(), name: 'Pommes de terre', quantity, unit: 'g' }, null)
  const change = (left: string): ChangeLine => ({
    kind: 'change',
    id: 'l1',
    checked: true,
    name: 'Levure',
    place: 'pantry',
    productId: 'p1',
    version: 1,
    before: { quantity: 2400, unit: 'g' },
    left,
    unit: 'g',
  })

  // La borne de 1 000 ne vaut que pour ce que lit le modèle (§ 11.2) : ce qu'on écrit soi-même va jusqu'à celle de l'API.
  it.each(['2 500,5', '100 000', '0,1'])('une quantité écrite à la main de « %s » se range', (quantity) => {
    expect(product(quantity)).toEqual({})
  })

  it.each(['100 000,5', '0,05', 'beaucoup'])('une quantité de « %s » est refusée', (quantity) => {
    expect(product(quantity)).toEqual({ quantity: errors.quantity })
  })

  it.each(['2 000', '0', '100 000'])('il en reste « %s » : le changement se range', (left) => {
    expect(errorsOf(change(left), null)).toEqual({})
  })

  it('il en reste plus que ce que l’API prend : refusé', () => {
    expect(errorsOf(change('100 001'), null)).toEqual({ left: errors.left })
  })
})
