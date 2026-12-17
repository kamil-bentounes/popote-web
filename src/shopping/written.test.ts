import { describe, expect, it } from 'vitest'
import { quantity } from '../test/shopping'
import { ofName, writtenEstimate, writtenQuantities } from './written'

const nbsp = (text: string) => text.replace(/ (?=\p{L})/gu, '\u00a0')

describe('writtenQuantities', () => {
  it.each([
    [[quantity(300)], '300 g'],
    [[quantity(300), quantity(2, 'piece')], '300 g + 2'],
    [[quantity(1200), quantity(12.5, 'cl')], '1\u202f200 g + 12,5 cl'],
    [[quantity(4, 'boîte')], '4 boîtes'],
    [[quantity(1, 'boîte'), quantity(2, 'bocal')], '1 boîte + 2 bocaux'],
    [[], ''],
  ])('%j : « %s »', (quantities, written) => {
    expect(writtenQuantities(quantities)).toBe(nbsp(written))
  })
})

describe('writtenEstimate', () => {
  it.each([
    [6_620, '66'],
    [6_650, '67'],
    [99, '1'],
    [123_400, '1\u202f234'],
  ])('%i centimes : « environ %s € »', (cents, euros) => {
    expect(writtenEstimate(cents)).toBe(`${euros}\u00a0€`)
  })
})

describe('ofName', () => {
  it.each([
    ['Oignons', 'd’oignons'],
    ['Épinards', 'd’épinards'],
    ['Herbes', 'd’herbes'],
    ['Huile', 'd’huile'],
    ['Haricots verts', 'de haricots verts'],
    ['Homard', 'de homard'],
    ['Riz', 'de riz'],
    ['Lait', 'de lait'],
    ['Yaourt ou spécialité laitière nature', 'de yaourt ou spécialité laitière nature'],
    ['Ylang-ylang', 'd’ylang-ylang'],
  ])('« %s » : « %s »', (name, written) => {
    expect(ofName(name)).toBe(written)
  })
})
