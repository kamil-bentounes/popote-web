import { describe, expect, it } from 'vitest'
import { dayNumber, formatDayMonth, formatLongDay, formatShortDay, formatWeekdayIn, formatWeekdayNumber, offsetFrom, parisDay, shiftDay, weekdayInitial } from './days'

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

  it('se décalent d’un nombre de jours du calendrier, à travers le passage à l’heure d’hiver et un changement de mois ou d’année', () => {
    expect(shiftDay('2026-11-15', -2)).toBe('2026-11-13')
    expect(shiftDay('2026-10-26', -1)).toBe('2026-10-25')
    expect(shiftDay('2026-12-01', -1)).toBe('2026-11-30')
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('refusent un jour qui n’en est pas un', () => {
    expect(() => offsetFrom('2026-11-15', '2026-13-01')).toThrow(RangeError)
    expect(() => shiftDay('2026-11', 1)).toThrow(RangeError)
    expect(() => formatShortDay('15/11/2026')).toThrow(RangeError)
    expect(() => formatDayMonth('2026-11')).toThrow(RangeError)
  })

  it('s’écrivent avec leur mois, et « 1er » pour le premier', () => {
    expect(formatDayMonth('2026-11-19')).toBe('19 novembre')
    expect(formatDayMonth('2026-12-01')).toBe('1er décembre')
    expect(formatDayMonth('2027-02-13')).toBe('13 février')
  })

  it('disent leur année en toutes lettres quand elle n’est pas celle d’aujourd’hui', () => {
    expect(formatLongDay('2026-12-31', '2026-01-01')).toBe('jeudi 31 décembre')
    expect(formatLongDay('2025-12-31', '2026-01-01')).toBe('mercredi 31 décembre 2025')
    expect(formatLongDay('2027-01-01', '2026-12-31')).toBe('vendredi 1er janvier 2027')
  })
})

describe('le jour de Paris d’un instant de l’API', () => {
  it('suit l’heure de Paris, pas celle de l’appareil ni d’UTC, à travers les changements d’heure', () => {
    expect(parisDay('2026-11-15T22:59:59Z')).toBe('2026-11-15')
    expect(parisDay('2026-11-15T23:00:00Z')).toBe('2026-11-16')
    // Heure d'été : minuit à Paris est 22 h UTC.
    expect(parisDay('2026-10-24T21:59:59Z')).toBe('2026-10-24')
    expect(parisDay('2026-10-24T22:00:00Z')).toBe('2026-10-25')
    expect(parisDay('2027-03-28T22:30:00+00:00')).toBe('2027-03-29')
  })

  it('refuse un instant qui n’en est pas un', () => {
    expect(() => parisDay('demain')).toThrow(RangeError)
  })
})
