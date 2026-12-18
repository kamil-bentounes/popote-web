import { describe, expect, it } from 'vitest'
import type { Chore, ResolvableChore, Today } from '../api/ressources/today'
import { chorePhrase, invitationPhrase, resolvedPhrase } from './chores'

// Vendredi 13 novembre 2026 : le jour que rend P1 dans `todayState`.
const FRIDAY = '2026-11-13'
// Sam lit l'accueil ; Léa est l'autre membre du foyer.
const SAM = '00000000-0000-4000-8000-0000000000c1'
const LEA = '00000000-0000-4000-8000-0000000000c2'
const SAM_READS = {
  me: SAM,
  members: [
    { id: SAM, first_name: 'Sam', role: 'owner' as const, is_me: true, color_slot: 1 },
    { id: LEA, first_name: 'Léa', role: 'member' as const, is_me: false, color_slot: 2 },
  ],
}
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
    ['plusieurs parts à jeter', discard(3), '3 parts de chili décongelées depuis le 5 novembre\u202f: à jeter.'],
    ['décongelée le premier du mois', discard(1, '2026-11-01'), 'Une part de chili décongelée depuis le 1er novembre\u202f: à jeter.'],
    ['des parts à sortir pour demain midi', takeOut(2, '2026-11-14', 'lunch'), 'Sors 2 parts de chili pour demain midi.'],
    ['un nom avec sa majuscule, élidé devant une voyelle', { ...takeOut(2, '2026-11-14', 'lunch'), dish_short_name: 'Omelette' }, 'Sors 2 parts d’omelette pour demain midi.'],
    ['un « y » devant une voyelle ne s’élide pas', { ...takeOut(2, '2026-11-14', 'lunch'), dish_short_name: 'Yaourt glacé' }, 'Sors 2 parts de yaourt glacé pour demain midi.'],
    ['une seule, pour demain soir', takeOut(1, '2026-11-14', 'dinner'), 'Sors une part de chili pour demain soir.'],
    ['pour ce soir', takeOut(2, FRIDAY, 'dinner'), 'Sors 2 parts de chili pour ce soir.'],
    ['pour ce midi', takeOut(2, FRIDAY, 'lunch'), 'Sors 2 parts de chili pour ce midi.'],
    ['plus loin dans la semaine : son jour', takeOut(2, '2026-11-19', 'lunch'), 'Sors 2 parts de chili pour jeudi midi.'],
    ['au-delà d’une semaine : son jour et sa date', takeOut(2, '2026-11-26', 'dinner'), 'Sors 2 parts de chili pour jeudi 26 soir.'],
  ])('%s', (_case, chore, phrase) => {
    expect(text(chorePhrase(chore, FRIDAY, SAM_READS))).toBe(phrase)
  })

  it('« demain » se compte en jours du calendrier, d’un mois à l’autre', () => {
    expect(text(chorePhrase(takeOut(2, '2026-12-01', 'lunch'), '2026-11-30', SAM_READS))).toBe('Sors 2 parts de chili pour demain midi.')
  })

  it('un nom court qui contient du HTML reste du texte', () => {
    expect(text(chorePhrase({ ...discard(1), dish_short_name: '<b>chili</b>' }, FRIDAY, SAM_READS))).toBe('Une part de <b>chili</b> décongelée depuis le 5 novembre\u202f: à jeter.')
  })
})

const LASAGNES = { dish_id: '00000000-0000-4000-8000-0000000000a1', dish_short_name: 'lasagnes', portion_ids: ['00000000-0000-4000-8000-0000000000b1'] }

describe('les choses à faire de la bulle du frigo, reprises au mot près (§ 4.4, § 8)', () => {
  it.each<[string, Chore, string]>([
    ['une part à jeter, périmée', { ...LASAGNES, kind: 'discard', origin: 'fridge', due_on: '2026-11-12', taken_out_on: null }, 'Une part de lasagnes périmée depuis le 12 novembre\u202f: à jeter.'],
    ['une part sortie du congélateur', { ...LASAGNES, kind: 'discard', origin: 'taken_out', due_on: '2026-11-12', taken_out_on: '2026-11-10' }, 'Une part de lasagnes décongelée depuis le 10 novembre\u202f: à jeter.'],
    [
      'une part à jeter encore liée à un repas passé pas noté',
      { ...LASAGNES, kind: 'ask_eaten', meal: { day: '2026-11-11', meal: 'dinner' }, person_id: SAM, slot_version: 3 },
      'Tu l’as mangée mercredi soir\u202f? Ta part de lasagnes est à jeter.',
    ],
    [
      'une part prévue qu’on n’a pas mangée',
      { ...LASAGNES, kind: 'ask_fate', meal: { day: '2026-11-12', meal: 'lunch' }, person_id: SAM, portion_version: 2, noted: 'eaten_other', freeze: 'yes', freeze_refusal: null },
      'Et ta part de lasagnes\u202f? Tu as mangé autre chose.',
    ],
    [
      'la part du repas passé de l’autre membre : la question le nomme',
      { ...LASAGNES, kind: 'ask_eaten', meal: { day: '2026-11-11', meal: 'dinner' }, person_id: LEA, slot_version: 3 },
      'Léa l’a mangée mercredi soir\u202f? Sa part de lasagnes est à jeter.',
    ],
  ])('%s', (_case, chore, phrase) => {
    expect(text(chorePhrase(chore, FRIDAY, SAM_READS))).toBe(phrase)
  })
})

describe('la confirmation d’une chose réglée (§ 4.2)', () => {
  it.each<[string, ResolvableChore, number, number, string]>([
    ['une part jetée', discard(1), 1, 0, 'Merci\u202f! Frigo propre.'],
    ['des parts sorties', takeOut(2, '2026-11-14', 'lunch'), 2, 0, '2 parts sorties\u202f! Prêtes pour demain midi.'],
    ['une seule', takeOut(1, '2026-11-14', 'dinner'), 1, 0, 'Une part sortie\u202f! Prête pour demain soir.'],
    ['le compte est celui des parts réglées, pas celui de la chose', takeOut(3, FRIDAY, 'dinner'), 2, 0, '2 parts sorties\u202f! Prêtes pour ce soir.'],
  ])('%s', (_case, chore, count, toDiscard, phrase) => {
    expect(text(resolvedPhrase(chore, count, FRIDAY, toDiscard))).toBe(phrase)
  })
})

describe('l’invitation à cuisiner (§ 4.2)', () => {
  const newSession = (highlight: boolean, suggested_day = '2026-11-15'): Today['worlds']['kitchen'] => ({ state: 'new_session', highlight, suggested_day })

  it('plus rien de prévu et aucune session : le jour proposé', () => {
    expect(text(invitationPhrase(newSession(true), FRIDAY, false)!)).toBe('On cuisine dimanche\u202f? Touche «\u202fCuisiner\u202f», ou dis-le-moi.')
  })

  it('le jour proposé est aujourd’hui', () => {
    expect(text(invitationPhrase(newSession(true, FRIDAY), FRIDAY, false)!)).toBe('On cuisine aujourd’hui\u202f? Touche «\u202fCuisiner\u202f», ou dis-le-moi.')
  })

  it('Popote se repose : seulement la tuile, le champ est éteint', () => {
    expect(text(invitationPhrase(newSession(true, FRIDAY), FRIDAY, true)!)).toBe('On cuisine aujourd’hui\u202f? Touche «\u202fCuisiner\u202f».')
  })

  it.each<[string, Today['worlds']['kitchen']]>([
    ['des repas encore prévus', newSession(false)],
    ['une session ouverte', { state: 'menu', servings: 4, target: 10 }],
    ['un minuteur qui sonne', { state: 'ringing' }],
  ])('aucune invitation : %s', (_case, kitchen) => {
    expect(invitationPhrase(kitchen, FRIDAY, false)).toBeNull()
  })
})

describe('les choses à faire du monde Cuisiner (monde Cuisiner, § 14)', () => {
  const SESSION = '00000000-0000-4000-8000-0000000000e1'
  const toStore = (portions: number): Chore => ({ kind: 'to_store', session_id: SESSION, portions, since: '2026-11-13T16:00:00Z' })
  const paused = (since: string): Chore => ({ kind: 'paused', session_id: SESSION, since })

  it.each<[string, Chore, string]>([
    ['une session à ranger depuis plus d’une heure', toStore(10), 'À ranger\u202f: les 10 barquettes de la session.'],
    ['une seule barquette', toStore(1), 'À ranger\u202f: la barquette de la session.'],
    ['en pause depuis hier', paused('2026-11-12T10:40:00Z'), 'En pause depuis hier. On reprend, ou on arrête\u202f?'],
    ['en pause depuis quelques jours : son jour', paused('2026-11-10T08:00:00Z'), 'En pause depuis mardi. On reprend, ou on arrête\u202f?'],
    ['en pause depuis plus d’une semaine : son jour et sa date', paused('2026-11-03T08:00:00Z'), 'En pause depuis mardi 3. On reprend, ou on arrête\u202f?'],
    // Le jour de la pause est celui de Paris : 0 h 30 le mercredi 11 à Paris, c'est encore mardi en UTC.
    ['le jour de la pause se lit à l’heure de Paris', paused('2026-11-10T23:30:00Z'), 'En pause depuis mercredi. On reprend, ou on arrête\u202f?'],
  ])('%s', (_case, chore, phrase) => {
    expect(text(chorePhrase(chore, FRIDAY, SAM_READS))).toBe(phrase)
  })
})
