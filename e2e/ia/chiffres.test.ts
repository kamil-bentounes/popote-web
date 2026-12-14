import { describe, expect, it } from 'vitest'
import { numbersKnown, numbersSaid } from './chiffres.ts'

describe('les chiffres d’une réponse', () => {
  it.each([
    ['1\u202f240 kcal sur 2\u00a0000', [1240, 2000]],
    ['il reste 1 150 €', [1150]],
    ['2,5 parts à 19 h 30', [2.5, 19, 30]],
    ['ce soir, c’est lasagnes', []],
  ])('« %s » dit %j', (text, numbers) => {
    expect(numbersSaid(text)).toEqual(numbers)
  })
})

describe('les chiffres que la base connaît', () => {
  it('lit les nombres, ceux écrits dans les textes, et les centimes en euros', () => {
    const known = numbersKnown({ energy: { value: 1240 }, day: '2026-11-13', remaining_cents: 115_000, rate: 2.5, label: null, ok: true })
    expect([...known].sort((a, b) => a - b)).toEqual([2.5, 11, 13, 1150, 1240, 2026, 115_000])
  })
})
