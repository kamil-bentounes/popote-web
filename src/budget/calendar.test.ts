import { describe, expect, it } from 'vitest'
import {
  dayOfMonth,
  formatDayHeader,
  formatFirstDay,
  formatInstantDay,
  formatMonth,
  formatMonths,
  formatOperationDay,
  formatParisDayIn,
  formatReadAt,
  formatWeekday,
  formatWeekdayMonth,
  nextMonth,
} from './calendar'

describe('les jours et les mois de l’API', () => {
  it('écrit le jour d’une opération, sans le mois et sans majuscule', () => {
    expect(formatWeekday('2026-11-12')).toBe('jeudi 12')
    expect(formatWeekday('2026-12-01')).toBe('mardi 1er')
  })

  it('écrit le jour d’une opération avec son mois quand elle compte dans un autre', () => {
    expect(formatWeekdayMonth('2026-11-30')).toBe('lundi 30 novembre')
    expect(formatWeekdayMonth('2026-12-01')).toBe('mardi 1er décembre')
  })

  it('écrit le jour de l’en-tête avec une majuscule', () => {
    expect(formatDayHeader('2026-11-13')).toBe('Vendredi 13 nov.')
    expect(formatDayHeader('2026-11-02')).toBe('Lundi 2 nov.')
    expect(formatDayHeader('2027-01-01')).toBe('Vendredi 1er janv.')
  })

  it('ne dépend pas du fuseau de l’appareil : un jour reste ce jour', () => {
    // Le 1er à minuit en UTC est encore le 31 à Los Angeles : le jour de l'API ne doit pas reculer.
    expect(formatDayHeader('2026-12-01')).toBe('Mardi 1er déc.')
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
    expect(formatReadAt('2026-11-01T20:00:00Z', '2026-11-13')).toEqual({ day: '1er nov.', time: '21 h' })
  })

  it('suit l’heure d’été de Paris', () => {
    expect(formatReadAt('2026-07-01T19:00:00Z', '2026-07-01')).toEqual({ day: 'today', time: '21 h' })
  })
})

describe('formatInstantDay', () => {
  it('écrit le jour de Paris d’un instant, avec l’année, le premier du mois « 1er »', () => {
    expect(formatInstantDay('2027-05-12T00:00:00Z')).toBe('12 mai 2027')
    expect(formatInstantDay('2027-11-01T09:00:00+00:00')).toBe('1er novembre 2027')
  })

  it('prend le jour de Paris, pas celui de l’UTC', () => {
    // 23 h UTC le 31 octobre = 0 h le 1er novembre à Paris (heure d'hiver).
    expect(formatInstantDay('2027-10-31T23:00:00Z')).toBe('1er novembre 2027')
  })

  it('refuse un instant illisible', () => {
    expect(() => formatInstantDay('demain')).toThrow(RangeError)
  })
})

describe('formatParisDayIn', () => {
  it('donne le jour à Paris, même quand l’heure UTC est encore la veille, et son mois quand ce n’est pas celui donné', () => {
    expect(formatParisDayIn('2026-11-30T20:00:00Z', '2026-11')).toBe('30')
    expect(formatParisDayIn('2026-11-30T23:30:00Z', '2026-12')).toBe('1er')
    expect(formatParisDayIn('2026-11-30T23:30:00Z', '2026-11')).toBe('1er décembre')
  })

  it('refuse un instant mal formé', () => {
    expect(() => formatParisDayIn('hier soir', '2026-11')).toThrow(RangeError)
  })
})

describe('formatOperationDay', () => {
  it('dit le mois d’une opération hors du mois montré, ou qui compte dans un autre mois que le sien', () => {
    expect(formatOperationDay('2026-12-06', '2026-12', '2026-12')).toBe('dimanche 6')
    expect(formatOperationDay('2026-11-06', '2026-11', '2026-12')).toBe('vendredi 6 novembre')
    expect(formatOperationDay('2026-11-30', '2026-12', '2026-12')).toBe('lundi 30 novembre')
  })
})
