import { describe, expect, it } from 'vitest'
import { formatDuration, formatKcal } from './format'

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
