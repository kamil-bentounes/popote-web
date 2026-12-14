import { describe, expect, it } from 'vitest'
import { parisDayOfMonth, parisTime, usageLevel } from './usage'

describe('usageLevel : le seuil de l’API, appliqué ici seulement', () => {
  it.each([
    [62, 20, 'ok'],
    [20, 20, 'ok'],
    [19, 20, 'warn'],
    [1, 20, 'warn'],
    [0, 20, 'full'],
    [5, null, 'ok'],
    [0, null, 'full'],
  ] as const)('il reste %i %% sous un seuil de %s : %s', (remaining, warnBelow, level) => {
    expect(usageLevel(remaining, warnBelow)).toBe(level)
  })
})

describe('les retours se lisent à Paris', () => {
  it('l’heure, en hiver comme en été, avec ses minutes quand il y en a', () => {
    expect(parisTime('2026-11-21T05:00:00Z')).toBe('6\u00a0h')
    expect(parisTime('2026-07-01T04:00:00Z')).toBe('6\u00a0h')
    expect(parisTime('2026-11-21T05:30:00Z')).toBe('6\u00a0h\u00a030')
    expect(parisTime('2026-11-21T05:05:00Z')).toBe('6\u00a0h\u00a005')
  })

  it('le jour du mois : le soir du 30 en UTC est déjà le 1er à Paris', () => {
    expect(parisDayOfMonth('2026-11-30T23:30:00Z')).toBe(1)
    expect(parisDayOfMonth('2026-12-01T05:00:00Z')).toBe(1)
    expect(parisDayOfMonth('2026-12-15T05:00:00Z')).toBe(15)
  })
})
