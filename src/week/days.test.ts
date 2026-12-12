import { describe, expect, it } from 'vitest'
import { dayNumber, formatShortDay, formatWeekdayIn, formatWeekdayNumber, offsetFrom, weekdayInitial } from './days'

describe('les jours civils de la semaine', () => {
  it('comptent les écarts en jours entiers, à travers le passage à l’heure d’hiver et un changement de mois', () => {
    expect(offsetFrom('2026-11-15', '2026-11-16')).toBe(1)
    expect(offsetFrom('2026-11-15', '2026-11-08')).toBe(-7)
    expect(offsetFrom('2026-10-24', '2026-10-26')).toBe(2)
    expect(offsetFrom('2026-11-30', '2026-12-01')).toBe(1)
  })

  it('s’écrivent sans qu’aucun fuseau ne les décale', () => {
    expect(formatWeekdayNumber('2026-11-18')).toBe('mercredi 18')
    expect(formatShortDay('2026-11-17')).toBe('mar. 17')
    expect(weekdayInitial('2026-11-18')).toBe('M')
    expect(dayNumber('2026-11-01')).toBe(1)
  })

  it('portent leur numéro au-delà de six jours, où le nom seul serait celui de deux jours', () => {
    expect(formatWeekdayIn('2026-11-15', '2026-11-21')).toBe('samedi')
    expect(formatWeekdayIn('2026-11-15', '2026-11-09')).toBe('lundi')
    expect(formatWeekdayIn('2026-11-15', '2026-11-08')).toBe('dimanche 8')
  })

  it('refusent un jour qui n’en est pas un', () => {
    expect(() => offsetFrom('2026-11-15', '2026-13-01')).toThrow(RangeError)
    expect(() => formatShortDay('15/11/2026')).toThrow(RangeError)
  })
})
