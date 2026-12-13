import { describe, expect, it } from 'vitest'
import type { Today } from '../api/ressources/today'
import { fridgePhrase, kitchenPhrase, weekPhrase } from './worlds'

type Worlds = Today['worlds']

// Vendredi 13 novembre 2026 : le jour que rend P1 dans `todayState`.
const FRIDAY = '2026-11-13'
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ')

describe('la phrase de la tuile Semaine (§ 4.5)', () => {
  it.each<[string, Worlds['week'], string]>([
    ['deux repas ou plus après celui du moment, le premier demain', { state: 'upcoming', next: [{ day: '2026-11-14', meal: 'lunch', kind: 'portion', short_name: 'chili' }, { day: '2026-11-14', meal: 'dinner', kind: 'portion', short_name: 'curry' }] }, 'Demain : chili, puis curry'],
    ['seuls les deux premiers sont cités', { state: 'upcoming', next: [{ day: '2026-11-14', meal: 'lunch', kind: 'portion', short_name: 'chili' }, { day: '2026-11-15', meal: 'dinner', kind: 'portion', short_name: 'curry' }, { day: '2026-11-16', meal: 'dinner', kind: 'portion', short_name: 'dahl' }] }, 'Demain : chili, puis curry'],
    ['un seul', { state: 'upcoming', next: [{ day: '2026-11-14', meal: 'dinner', kind: 'portion', short_name: 'chili' }] }, 'Demain : chili'],
    ['le premier n’est pas demain : son jour', { state: 'upcoming', next: [{ day: '2026-11-19', meal: 'dinner', kind: 'portion', short_name: 'chili' }, { day: '2026-11-20', meal: 'lunch', kind: 'portion', short_name: 'curry' }] }, 'Jeudi : chili, puis curry'],
    [
      '« Resto » et « pas là » sont prévus, jamais « rien de prévu » (cas 59)',
      { state: 'upcoming', next: [{ day: '2026-11-14', meal: 'lunch', kind: 'other', short_name: 'Resto' }, { day: '2026-11-14', meal: 'dinner', kind: 'away', short_name: null }] },
      'Demain : Resto, puis pas là',
    ],
    ['« pas là » en premier', { state: 'upcoming', next: [{ day: '2026-11-19', meal: 'lunch', kind: 'away', short_name: null }] }, 'Jeudi : pas là'],
    ['aucun', { state: 'nothing_planned' }, 'Rien de prévu'],
    ['une liste vide vaut aucun', { state: 'upcoming', next: [] }, 'Rien de prévu'],
  ])('%s', (_case, week, phrase) => {
    expect(weekPhrase(week, FRIDAY)).toBe(phrase)
  })

  it('« Demain » se compte en jours du calendrier, d’un mois à l’autre', () => {
    expect(weekPhrase({ state: 'upcoming', next: [{ day: '2026-12-01', meal: 'lunch', kind: 'portion', short_name: 'chili' }] }, '2026-11-30')).toBe('Demain : chili')
  })

  it('un nom court qui contient du HTML reste du texte', () => {
    expect(weekPhrase({ state: 'upcoming', next: [{ day: '2026-11-14', meal: 'lunch', kind: 'portion', short_name: '<b>chili</b>' }] }, FRIDAY)).toBe('Demain : <b>chili</b>')
  })
})

const fridge = (overrides: Partial<Worlds['fridge']>): Worlds['fridge'] => ({ state: 'ok', portions: 0, dishes: 0, to_take_out: 0, to_discard: 0, single_dish: null, ...overrides })
const chili = (portions: number) => ({ short_name: 'chili', portions })

describe('la phrase de la tuile Frigo (§ 4.5)', () => {
  it.each<[string, Worlds['fridge'], string]>([
    ['un seul plat, rien à faire', fridge({ portions: 12, dishes: 1, single_dish: chili(12) }), '12 parts de chili'],
    ['une seule part', fridge({ portions: 1, dishes: 1, single_dish: chili(1) }), '1 part de chili'],
    ['plusieurs plats, rien à faire', fridge({ portions: 18, dishes: 2 }), '18 parts, 2 plats'],
    ['des parts à sortir', fridge({ state: 'to_take_out', portions: 18, dishes: 2, to_take_out: 2 }), '18 parts, 2 à sortir'],
    ['des parts à sortir, un seul plat', fridge({ state: 'to_take_out', portions: 12, dishes: 1, to_take_out: 2, single_dish: chili(12) }), '12 parts de chili, 2 à sortir'],
    ['des parts à jeter', fridge({ state: 'to_discard', portions: 18, dishes: 2, to_discard: 1 }), '18 parts, 1 à jeter'],
    ['des parts à jeter, un seul plat (capture 01)', fridge({ state: 'to_discard', portions: 12, dishes: 1, to_discard: 1, single_dish: chili(12) }), '12 parts de chili, 1 à jeter'],
    ['« à jeter » passe avant « à sortir »', fridge({ state: 'to_discard', portions: 18, dishes: 2, to_take_out: 2, to_discard: 1 }), '18 parts, 1 à jeter'],
    ['plus rien à manger, une part à jeter', fridge({ state: 'to_discard', to_discard: 1 }), '0 part, 1 à jeter'],
    ['vide', fridge({ state: 'empty' }), 'Vide'],
  ])('%s', (_case, state, phrase) => {
    expect(plain(fridgePhrase(state))).toBe(phrase)
  })

  it('les grands nombres prennent l’espace des milliers', () => {
    expect(plain(fridgePhrase(fridge({ portions: 1200, dishes: 3 })))).toBe('1 200 parts, 3 plats')
  })
})

describe('la phrase de la tuile Cuisiner (§ 4.5)', () => {
  it.each<[string, Worlds['kitchen'], string]>([
    ['des repas prévus, aucune session', { state: 'new_session', highlight: false, suggested_day: '2026-11-15' }, 'Nouvelle session'],
    ['plus aucun repas prévu : le jour de cuisine habituel', { state: 'suggest', highlight: true, suggested_day: '2026-11-15' }, 'On cuisine dimanche ?'],
    ['une session en cours', { state: 'in_progress', highlight: false, suggested_day: '2026-11-15' }, 'Session en cours'],
  ])('%s', (_case, kitchen, phrase) => {
    expect(plain(kitchenPhrase(kitchen))).toBe(phrase)
  })

  it('le point d’interrogation ne part jamais seul à la ligne : une espace fine insécable le tient', () => {
    expect(kitchenPhrase({ state: 'suggest', highlight: true, suggested_day: '2026-11-15' })).toBe('On cuisine dimanche\u202f?')
  })
})
