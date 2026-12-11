import { describe, expect, it } from 'vitest'
import { dayOfMonth, formatDayHeader, formatWeekday, formatFirstDay, formatMonth, formatMonths, formatReadAt, nextMonth } from './calendar'

describe('les jours et les mois de l’API', () => {
  it('écrit le jour d’une opération, sans le mois et sans majuscule', () => {
    expect(formatWeekday('2026-11-12')).toBe('jeudi 12')
    expect(formatWeekday('2026-12-01')).toBe('mardi 1')
  })

  it('écrit le jour de l’en-tête avec une majuscule', () => {
    expect(formatDayHeader('2026-11-13')).toBe('Vendredi 13 nov.')
    expect(formatDayHeader('2026-11-02')).toBe('Lundi 2 nov.')
  })

  it('ne dépend pas du fuseau de l’appareil : un jour reste ce jour', () => {
    // Le 1er à minuit en UTC est encore le 31 à Los Angeles : le jour de l'API ne doit pas reculer.
    expect(formatDayHeader('2026-12-01')).toBe('Mardi 1 déc.')
  })

  it('écrit un mois en minuscules, et le mois qui suit', () => {
    expect(formatMonth('2026-11')).toBe('novembre')
    expect(nextMonth('2026-11')).toBe('2026-12')
    expect(nextMonth('2026-12')).toBe('2027-01')
  })

  it('écrit plusieurs mois en une liste', () => {
    expect(formatMonths(['2026-10', '2026-11'])).toBe('octobre et novembre')
  })

  it('écrit le premier jour d’un mois « 1er », les autres en chiffres', () => {
    expect(formatFirstDay('2026-12-01')).toBe('1er décembre')
    expect(formatFirstDay('2026-12-15')).toBe('15 décembre')
    expect(dayOfMonth('2026-11-02')).toBe(2)
  })

  it('refuse un jour ou un mois mal formé', () => {
    expect(() => formatDayHeader('13/11/2026')).toThrow(RangeError)
    expect(() => formatMonth('2026-13')).toThrow(RangeError)
  })
})

describe('formatReadAt', () => {
  it('dit l’heure de Paris, le jour même', () => {
    expect(formatReadAt('2026-11-13T20:00:00Z', '2026-11-13')).toEqual({ day: 'today', time: '21 h' })
    expect(formatReadAt('2026-11-13T05:07:00+00:00', '2026-11-13')).toEqual({ day: 'today', time: '6 h 07' })
  })

  it('dit « hier » pour la veille à Paris, même si l’heure UTC est encore la veille du jour d’après', () => {
    // 23 h 30 UTC le 12 = 0 h 30 le 13 à Paris : c'est aujourd'hui.
    expect(formatReadAt('2026-11-12T23:30:00Z', '2026-11-13')).toEqual({ day: 'today', time: '0 h 30' })
    expect(formatReadAt('2026-11-12T20:00:00Z', '2026-11-13')).toEqual({ day: 'yesterday', time: '21 h' })
  })

  it('donne le jour pour une lecture plus ancienne', () => {
    expect(formatReadAt('2026-11-10T20:00:00Z', '2026-11-13')).toEqual({ day: '10 nov.', time: '21 h' })
  })

  it('suit l’heure d’été de Paris', () => {
    expect(formatReadAt('2026-07-01T19:00:00Z', '2026-07-01')).toEqual({ day: 'today', time: '21 h' })
  })
})
