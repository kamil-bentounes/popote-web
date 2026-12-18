import { describe, expect, it } from 'vitest'
import { formatAmount, formatDuration, formatKcal, formatLineQuantity, formatQuantity } from './format'

// Les unités suivent une espace insécable (spec du monde Cuisiner, § 19) : elle s'écrit ici en clair.
const nbsp = (text: string) => text.replaceAll(' ', '\u00a0')

describe('formatDuration', () => {
  it.each([
    [0, '0 min'],
    [1, '1 min'],
    [15, '15 min'],
    [59, '59 min'],
    [60, '1 h'],
    [65, '1 h 05'],
    [70, '1 h 10'],
    [110, '1 h 50'],
    [125, '2 h 05'],
  ])('%i minutes : « %s »', (minutes, written) => {
    expect(formatDuration(minutes)).toBe(nbsp(written))
  })

  it('arrondit à la minute une durée que l’API rendrait avec une fraction', () => {
    expect(formatDuration(14.6)).toBe(nbsp('15 min'))
    expect(formatDuration(59.5)).toBe(nbsp('1 h'))
  })

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('refuse %s, qu’aucune durée ne vaut', (minutes) => {
    expect(() => formatDuration(minutes)).toThrow(RangeError)
  })
})

describe('formatKcal', () => {
  it.each([
    [480, '480 kcal'],
    [512.4, '512 kcal'],
    [1480, `1\u202f480 kcal`],
  ])('%s : « %s »', (kcal, written) => {
    expect(formatKcal(kcal)).toBe(nbsp(written))
  })
})

describe('formatQuantity', () => {
  it.each([
    [800, 'g', '800 g'],
    [1200, 'g', '1\u202f200 g'],
    [1333.33, 'g', '1\u202f333 g'],
    [12.5, 'cl', '12,5 cl'],
    [1.5, 'kg', '1,5 kg'],
    [0.5, 'l', '0,5 l'],
    // Ce qui ne se pèse pas se dit à la fraction de cuisine la plus proche.
    [0.25, 'pincée', '¼ pincée'],
    [0.75, 'verre', '¾ verre'],
    [2.33, 'louche', '2 ⅓ louches'],
    [0.67, null, '⅔'],
    [3.42, 'pincée', '3 ½ pincées'],
    [2.9, null, '3'],
    // Sous le quart (une recette pour 6 ramenée à 1 part), les huitièmes, sixièmes et cinquièmes ; sous le seizième, le centième.
    [0.13, 'pincée', '⅛ pincée'],
    [0.17, null, '⅙'],
    [0.2, 'pincée', '⅕ pincée'],
    [0.23, null, '¼'],
    [0.07, null, '⅛'],
    [0.05, 'pincée', '0,05 pincée'],
    // Un gramme se pèse au dixième au plus près : jamais « 8,33 g ».
    [8.33, 'g', '8,3 g'],
    [0.25, 'mg', '0,3 mg'],
    [4.05, 'ml', '4,1 ml'],
    [0.33, 'kg', '0,33 kg'],
    [0.25, 'l', '0,25 l'],
    [3, null, '3'],
    [4.5, null, '4 ½'],
    // Une pièce se compte en fractions à toute taille : le Pot-au-feu pour 20 parts écrivait « 16,7 » carottes.
    [12.5, null, '12 ½'],
    [16.67, null, '16 ⅔'],
    [13.33, 'gousse', '13 ⅓ gousses'],
    [20, null, '20'],
  ])('%s %s : « %s »', (quantity, unit, written) => {
    expect(formatQuantity(quantity, unit)).toBe(nbsp(written))
  })

  it.each([
    [0.75, 'c. à soupe', '¾\u00a0c. à soupe'],
    [1.27, 'c. à soupe', '1\u00a0¼\u00a0c. à soupe'],
    [0.6, 'c. à café', '⅔\u00a0c. à café'],
    [0.17, 'c. à café', '⅙\u00a0c. à café'],
    [9.9, 'c. à soupe', '10\u00a0c. à soupe'],
  ])('une cuillère se compte aussi en fractions, son unité écrite telle quelle : %s %s', (quantity, unit, written) => {
    expect(formatQuantity(quantity, unit)).toBe(written)
  })

  it.each([
    [20, 'pincée', '20\u00a0pincées'],
    [2.5, 'pincée', '2\u00a0½\u00a0pincées'],
    [3, 'brin', '3\u00a0brins'],
    [6, 'boîte', '6\u00a0boîtes'],
    // Le pluriel se dit à partir de deux, sur le nombre écrit : 1,9 gousse s'écrit « 2 ».
    [1.5, 'pincée', '1\u00a0½\u00a0pincée'],
    [1.9, 'gousse', '2\u00a0gousses'],
    [2, 'bocal', '2\u00a0bocaux'],
    [3, 'noix', '3\u00a0noix'],
    // Le premier mot porte le pluriel ; une abréviation n'en prend pas.
    [2, 'cuillère à soupe', '2\u00a0cuillères à soupe'],
    [12, 'u', '12\u00a0u'],
    [1.999, 'cl', '2\u00a0cl'],
  ])('l\'unité s\'accorde au nombre écrit : %s %s', (quantity, unit, written) => {
    expect(formatQuantity(quantity, unit)).toBe(written)
  })
})

describe('formatLineQuantity', () => {
  // Une recette portée à 20 parts écrivait « 1 000 g » de tomates et « 100 cl » de vin (verif-monde-recettes, tour 10).
  it.each([
    [1000, 'g', '1 kg'],
    [1333.33, 'g', '1,33 kg'],
    [999.6, 'g', '1 kg'],
    [2500, 'ml', '2,5 l'],
    [100, 'cl', '1 l'],
    [150, 'cl', '1,5 l'],
    [12, 'dl', '1,2 l'],
    // Sous le kilo ou le litre, l'unité de la recette reste.
    [999, 'g', '999 g'],
    [75, 'cl', '75 cl'],
    [800, 'ml', '800 ml'],
    [2, 'kg', '2 kg'],
    [3, 'pincée', '3 pincées'],
    [4, null, '4'],
  ])('%s %s : « %s »', (quantity, unit, written) => {
    expect(formatLineQuantity(quantity, unit)).toBe(nbsp(written))
  })
})

describe('formatAmount', () => {
  it('une valeur sûre, au dixième pour des grammes et à l’unité pour l’énergie', () => {
    expect(formatAmount({ value: 36, low: 36, high: 36 }, 'g')).toBe(nbsp('36 g'))
    expect(formatAmount({ value: 4.46, low: 4.46, high: 4.46 }, 'g')).toBe(nbsp('4,5 g'))
    expect(formatAmount({ value: 480.4, low: 480.4, high: 480.4 }, 'kcal')).toBe(nbsp('480 kcal'))
  })

  it('une fourchette s’écrit de sa borne basse à sa borne haute', () => {
    expect(formatAmount({ value: 500, low: 480, high: 540 }, 'kcal')).toBe(nbsp('480 à 540 kcal'))
    expect(formatAmount({ value: 36, low: 34.5, high: 38 }, 'g')).toBe(nbsp('34,5 à 38 g'))
  })

  it('une fourchette que l’arrondi referme s’écrit comme une valeur sûre', () => {
    expect(formatAmount({ value: 480.2, low: 480.1, high: 480.3 }, 'kcal')).toBe(nbsp('480 kcal'))
  })
})
