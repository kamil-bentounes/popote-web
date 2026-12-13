import { describe, expect, it } from 'vitest'
import type { Chore, ResolvableChore, Today } from '../api/ressources/today'
import { chorePhrase, invitationPhrase, resolvedPhrase } from './chores'

// Vendredi 13 novembre 2026 : le jour que rend P1 dans `todayState`.
const FRIDAY = '2026-11-13'
const text = ({ before = '', strong, after = '' }: { before?: string; strong: string; after?: string }) => `${before}${strong}${after}`

const CHILI = '00000000-0000-4000-8000-0000000000a2'
const discard = (portions: number, taken_out_on = '2026-11-05'): ResolvableChore => ({
  kind: 'discard',
  dish_id: CHILI,
  dish_short_name: 'chili',
  portion_ids: Array.from({ length: portions }, (_, index) => `00000000-0000-4000-8000-00000000000${index}`),
  origin: 'taken_out',
  due_on: '2026-11-07',
  taken_out_on,
})
const takeOut = (portions: number, day: string, meal: 'lunch' | 'dinner'): ResolvableChore => ({
  kind: 'take_out',
  dish_id: CHILI,
  dish_short_name: 'chili',
  portion_ids: Array.from({ length: portions }, (_, index) => `00000000-0000-4000-8000-00000000000${index}`),
  for: { day, meal },
})

describe('la chose à faire, dans la bulle (§ 4.2)', () => {
  it.each<[string, Chore, string]>([
    ['plusieurs parts à jeter', discard(3), '3 parts de chili décongelées depuis le 5 novembre : à jeter.'],
    ['décongelée le premier du mois', discard(1, '2026-11-01'), 'Une part de chili décongelée depuis le 1er novembre : à jeter.'],
    ['des parts à sortir pour demain midi', takeOut(2, '2026-11-14', 'lunch'), 'Sors 2 parts de chili pour demain midi.'],
    ['une seule, pour demain soir', takeOut(1, '2026-11-14', 'dinner'), 'Sors une part de chili pour demain soir.'],
    ['pour ce soir', takeOut(2, FRIDAY, 'dinner'), 'Sors 2 parts de chili pour ce soir.'],
    ['pour ce midi', takeOut(2, FRIDAY, 'lunch'), 'Sors 2 parts de chili pour ce midi.'],
    ['plus loin dans la semaine : son jour', takeOut(2, '2026-11-19', 'lunch'), 'Sors 2 parts de chili pour jeudi midi.'],
    ['au-delà d’une semaine : son jour et sa date', takeOut(2, '2026-11-26', 'dinner'), 'Sors 2 parts de chili pour jeudi 26 soir.'],
  ])('%s', (_case, chore, phrase) => {
    expect(text(chorePhrase(chore, FRIDAY))).toBe(phrase)
  })

  it('« demain » se compte en jours du calendrier, d’un mois à l’autre', () => {
    expect(text(chorePhrase(takeOut(2, '2026-12-01', 'lunch'), '2026-11-30'))).toBe('Sors 2 parts de chili pour demain midi.')
  })

  it('un nom court qui contient du HTML reste du texte', () => {
    expect(text(chorePhrase({ ...discard(1), dish_short_name: '<b>chili</b>' }, FRIDAY))).toBe('Une part de <b>chili</b> décongelée depuis le 5 novembre : à jeter.')
  })
})

const LASAGNES = { dish_id: '00000000-0000-4000-8000-0000000000a1', dish_short_name: 'lasagnes', portion_ids: ['00000000-0000-4000-8000-0000000000b1'] }

describe('les choses à faire de la bulle du frigo, reprises au mot près (§ 4.4, § 8)', () => {
  it.each<[string, Chore, string]>([
    ['une part à jeter, périmée', { ...LASAGNES, kind: 'discard', origin: 'fridge', due_on: '2026-11-12', taken_out_on: null }, 'Une part de lasagnes périmée depuis le 12 novembre : à jeter.'],
    ['une part sortie du congélateur', { ...LASAGNES, kind: 'discard', origin: 'taken_out', due_on: '2026-11-12', taken_out_on: '2026-11-10' }, 'Une part de lasagnes décongelée depuis le 10 novembre : à jeter.'],
    [
      'une part à jeter encore liée à un repas passé pas noté',
      { ...LASAGNES, kind: 'ask_eaten', meal: { day: '2026-11-11', meal: 'dinner' }, person_id: 'p1', slot_version: 3 },
      'Tu l’as mangée mercredi soir ? Ta part de lasagnes est à jeter.',
    ],
    [
      'une part prévue qu’on n’a pas mangée',
      { ...LASAGNES, kind: 'ask_fate', meal: { day: '2026-11-12', meal: 'lunch' }, person_id: 'p1', portion_version: 2, noted: 'eaten_other', freeze: 'yes', freeze_refusal: null },
      'Et ta part de lasagnes ? Tu as mangé dehors.',
    ],
  ])('%s', (_case, chore, phrase) => {
    expect(text(chorePhrase(chore, FRIDAY))).toBe(phrase)
  })
})

describe('la confirmation d’une chose réglée (§ 4.2)', () => {
  it.each<[string, ResolvableChore, number, string]>([
    ['une part jetée', discard(1), 1, 'Merci ! Frigo propre.'],
    ['des parts sorties', takeOut(2, '2026-11-14', 'lunch'), 2, '2 parts sorties ! Prêtes pour demain midi.'],
    ['une seule', takeOut(1, '2026-11-14', 'dinner'), 1, 'Une part sortie ! Prête pour demain soir.'],
    ['le compte est celui des parts réglées, pas celui de la chose', takeOut(3, FRIDAY, 'dinner'), 2, '2 parts sorties ! Prêtes pour ce soir.'],
  ])('%s', (_case, chore, count, phrase) => {
    expect(text(resolvedPhrase(chore, count, FRIDAY))).toBe(phrase)
  })
})

describe('l’invitation à cuisiner (§ 4.2)', () => {
  const kitchen = (state: Today['worlds']['kitchen']['state'], suggested_day = '2026-11-15'): Today['worlds']['kitchen'] => ({ state, highlight: state === 'suggest', suggested_day })

  it('plus rien de prévu et aucune session en cours : le jour proposé', () => {
    expect(text(invitationPhrase(kitchen('suggest'), FRIDAY)!)).toBe('On cuisine dimanche ? Touche « Cuisiner », ou dis-le-moi.')
  })

  it('le jour proposé est aujourd’hui', () => {
    expect(text(invitationPhrase(kitchen('suggest', FRIDAY), FRIDAY)!)).toBe('On cuisine aujourd’hui ? Touche « Cuisiner », ou dis-le-moi.')
  })

  it.each(['new_session', 'in_progress'] as const)('aucune invitation quand Cuisiner dit « %s »', (state) => {
    expect(invitationPhrase(kitchen(state), FRIDAY)).toBeNull()
  })
})
