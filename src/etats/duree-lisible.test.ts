import { describe, expect, it } from 'vitest'
import { dureeLisible, readableMinutes } from './duree-lisible'

describe('dureeLisible', () => {
  it.each([
    [1, '1 seconde'],
    [2, '2 secondes'],
    [30, '30 secondes'],
    [59, '59 secondes'],
    [60, '1 minute'],
    [61, '1 minute et 1 seconde'],
    [90, '1 minute et 30 secondes'],
    [120, '2 minutes'],
    [3599, '59 minutes et 59 secondes'],
    [3600, '1 heure'],
    [3601, '1 heure et 1 minute'],
    [5400, '1 heure et 30 minutes'],
    [7199, '2 heures'],
    [7200, '2 heures'],
    [86_400, '24 heures'],
  ])('%i s se lit « %s »', (secondes, attendu) => {
    expect(dureeLisible(secondes)).toBe(attendu)
  })

  it('arrondit à la minute supérieure dès une heure : on n’annonce jamais une attente plus courte que la vraie', () => {
    expect(dureeLisible(3661)).toBe('1 heure et 2 minutes')
  })

  it('lit zéro comme « 0 seconde » (au singulier, comme le français)', () => {
    expect(dureeLisible(0)).toBe('0 seconde')
  })
})

describe('readableMinutes', () => {
  it.each([
    [0, '1 minute'],
    [1, '1 minute'],
    [60, '1 minute'],
    [61, '2 minutes'],
    [665, '12 minutes'],
    [900, '15 minutes'],
    [3601, '1 heure et 1 minute'],
  ])('%i s se lit « %s » : la minute entamée compte, jamais moins d’une', (secondes, attendu) => {
    expect(readableMinutes(secondes)).toBe(attendu)
  })
})
