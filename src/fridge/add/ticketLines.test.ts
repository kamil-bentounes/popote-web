import { describe, expect, it } from 'vitest'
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

// L'API range jusqu'à 100 000 dans l'unité du produit (`QUANTITY_MAX`) : un sac de 2,4 kg se compte en grammes. La borne de
// 1 000 de la spec (§ 8) écarte ce que le modèle lit sur une photo, pas ce qu'on écrit.
describe('errorsOf : la quantité d’un produit', () => {
  const written = (quantity: string) => ({ ...blankLine(), checked: true, name: 'Pommes de terre', quantity, unit: 'g' })
  const left = (amount: string): ChangeLine => ({
    kind: 'change',
    id: 'l1',
    checked: true,
    name: 'Levure',
    place: 'pantry',
    productId: 'p1',
    version: 1,
    before: null,
    left: amount,
    unit: 'g',
  })

  it.each(['2 500', '2 500,5', '100 000'])('« %s » g se range', (quantity) => {
    expect(errorsOf(written(quantity), null)).toEqual({})
  })

  it.each(['0', '100 000,5', '100 001'])('« %s » g ne se range pas, et la ligne dit les bornes', (quantity) => {
    expect(errorsOf(written(quantity), null)).toEqual({ quantity: 'De 0,1 à 100 000.' })
  })

  it.each([
    ['2 400', {}],
    ['100 000', {}],
    ['100 001', { left: 'De 0 à 100 000.' }],
  ])('il en reste « %s » g : %j', (amount, found) => {
    expect(errorsOf(left(amount), null)).toEqual(found)
  })
})

// Le champ date natif prend une année à 5 ou 6 chiffres tapée au clavier ; l'API, une date jusqu'au 31 décembre 9999 : refusée par
// elle, la date ne dirait pas quoi corriger. happy-dom vide une telle valeur, d'où ce test sans écran.
describe('errorsOf : l’année de « Bon jusqu’au »', () => {
  const product = (bestBefore: string) => ({ ...blankLine(), checked: true, name: 'Taboulé', bestBefore })
  const dish = (bestBefore: string) => ({ ...product(bestBefore), asDish: true, quantity: '1', dish: null })

  it.each(['22026-02-21', '202612-02-21'])('« %s » ne se range pas, ni en produit ni en plat, et le champ le dit', (bestBefore) => {
    expect(errorsOf(product(bestBefore), '2026-12-18')).toEqual({ bestBefore: 'L’année s’écrit en 4 chiffres.' })
    expect(errorsOf(dish(bestBefore), '2026-12-18')).toEqual({ bestBefore: 'L’année s’écrit en 4 chiffres.' })
  })

  it('une année à 4 chiffres se range', () => {
    expect(errorsOf(product('9999-12-31'), '2026-12-18')).toEqual({})
    expect(errorsOf(dish('2026-12-18'), '2026-12-18')).toEqual({})
  })
})
