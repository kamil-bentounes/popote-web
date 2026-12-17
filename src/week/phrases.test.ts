import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Week } from '../api/ressources/week'
import { week as texts } from '../textes/week'
import { day, other, portion, SAM, TODAY, week } from '../test/week'
import { bubblePhrase, labelText } from './phrases'

const said = (bubble: Week['bubble'], overrides: Partial<Week> = {}) => {
  const { before = '', strong, after = '' } = bubblePhrase(week({ bubble, ...overrides }))
  return { strong, text: `${before}${strong}${after}` }
}
const lunch = (offset: number) => ({ day: day(offset), meal: 'lunch' as const })
const dinner = (offset: number) => ({ day: day(offset), meal: 'dinner' as const })

describe('la bulle de la semaine (§ 5), au mot près', () => {
  it('1. l’autre a mangé ma part : son prénom, le plat, le repas à remplir', () => {
    const bubble = { kind: 'part_taken' as const, taker_first_name: 'Léa', dish_short_name: 'gratin', lost_meals: [dinner(0)], ids: ['n1'], replacement: null }
    expect(said(bubble)).toEqual({ strong: 'Léa a mangé ta part de gratin.', text: 'Léa a mangé ta part de gratin. Ton repas de ce soir est à remplir.' })
    expect(said({ ...bubble, lost_meals: [lunch(1)] }).text).toBe('Léa a mangé ta part de gratin. Ton repas de demain midi est à remplir.')
    expect(said({ ...bubble, lost_meals: [dinner(3)] }).text).toBe('Léa a mangé ta part de gratin. Ton repas de mercredi soir est à remplir.')
    expect(said({ ...bubble, dish_short_name: 'Gratin de courgettes' }).strong).toBe('Léa a mangé ta part de gratin de courgettes.')
  })

  it('1. plusieurs parts mangées se disent ensemble', () => {
    const bubble = { kind: 'part_taken' as const, taker_first_name: 'Léa', dish_short_name: 'gratin', lost_meals: [dinner(0), lunch(1)], ids: ['n1', 'n2'], replacement: null }
    expect(said(bubble)).toEqual({ strong: 'Léa a mangé 2 parts prévues pour toi.', text: 'Léa a mangé 2 parts prévues pour toi.' })
  })

  it('1. avec un remplacement, Popote le propose pour le premier repas perdu, s’il est dans la semaine lue (§ 6.1)', () => {
    const replacement = { dish_id: 'l', short_name: 'lasagnes', portion_id: 'p9', portion_version: 1 }
    const bubble = { kind: 'part_taken' as const, taker_first_name: 'Léa', dish_short_name: 'gratin', lost_meals: [lunch(1), dinner(2)], ids: ['n1', 'n2'], replacement }
    expect(said(bubble).text).toBe('Léa a mangé 2 parts prévues pour toi. Je te mets une part de lasagnes demain midi\u202f?')
    expect(said({ ...bubble, lost_meals: [dinner(9)] }).text).toBe('Léa a mangé ta part de gratin. Ton repas de mardi 24 soir est à remplir.')
  })

  it('1. sans prénom (parti du foyer) ni plat (plus aucune part), la phrase tient debout', () => {
    const bubble = { kind: 'part_taken' as const, taker_first_name: null, dish_short_name: null, lost_meals: [dinner(0)], ids: ['n1'], replacement: null }
    expect(said(bubble).text).toBe('L’autre a mangé ta part. Ton repas de ce soir est à remplir.')
    expect(said({ ...bubble, lost_meals: [] }).text).toBe('L’autre a mangé ta part.')
  })

  it('2. des parts neuves : « votre semaine » à deux, « ta semaine » seul, et le singulier', () => {
    expect(said({ kind: 'fresh_portions', count: 6 })).toEqual({ strong: '6 parts toutes prêtes\u202f!', text: '6 parts toutes prêtes\u202f! Je les place dans votre semaine\u202f?' })
    expect(said({ kind: 'fresh_portions', count: 1 }).text).toBe('Une part toute prête\u202f! Je la place dans votre semaine\u202f?')
    expect(said({ kind: 'fresh_portions', count: 6 }, { people: [{ person_id: SAM, first_name: 'Sam', color_slot: 1 }] }).text).toBe(
      '6 parts toutes prêtes\u202f! Je les place dans ta semaine\u202f?',
    )
  })

  it('3. des parts qui ne seront pas mangées à temps, avant le jour que dit l’API', () => {
    const bubble = { kind: 'unplaced_portions' as const, dish_id: 'd1', dish_short_name: 'lasagnes', count: 2, due_on: day(4), freezable: 'yes' as const }
    expect(said(bubble)).toEqual({ strong: '2 parts de lasagnes', text: '2 parts de lasagnes ne sont prévues nulle part avant jeudi.' })
    expect(said({ ...bubble, count: 1, due_on: day(1) }).text).toBe('Une part de lasagnes n’est prévue nulle part avant demain.')
  })

  it('élide « de » devant un plat ou un prénom qui commence par une voyelle', () => {
    const taken = { kind: 'part_taken' as const, taker_first_name: 'Léa', dish_short_name: 'omelette', lost_meals: [], ids: ['n1'], replacement: null }
    expect(said(taken).text).toBe('Léa a mangé ta part d’omelette.')
    const unplaced = { kind: 'unplaced_portions' as const, dish_id: 'd1', dish_short_name: 'Œufs mimosa', count: 2, due_on: day(4), freezable: 'no' as const }
    expect(said(unplaced).strong).toBe('2 parts d’œufs mimosa')
    expect(said({ ...unplaced, dish_short_name: 'hachis' }).strong).toBe('2 parts de hachis')
    expect([texts.partOf('Anaïs'), texts.partOf('Léa')]).toEqual(['part d’Anaïs', 'part de Léa'])
    expect([texts.partOf('Yaël'), texts.partOf('Yves')]).toEqual(['part de Yaël', 'part d’Yves'])
  })

  it('4. des repas pas notés : hier, un autre jour, ou depuis le plus ancien', () => {
    const bubble = { kind: 'uncaught_meals' as const, count: 2, oldest_day: day(-1), newest_day: day(-1) }
    expect(said(bubble)).toEqual({ strong: 'Hier, 2 repas pas notés.', text: 'Hier, 2 repas pas notés. On les rattrape\u202f?' })
    expect(said({ ...bubble, count: 1, oldest_day: day(-3), newest_day: day(-3) }).text).toBe('Jeudi, 1 repas pas noté. On le rattrape\u202f?')
    expect(said({ ...bubble, count: 5, oldest_day: day(-4), newest_day: day(-1) }).text).toBe('Depuis mercredi, 5 repas pas notés. On les rattrape\u202f?')
    expect(said({ ...bubble, count: 1, oldest_day: day(0), newest_day: day(0) }).text).toBe('Aujourd’hui, 1 repas pas noté. On le rattrape\u202f?')
  })

  it('4. au-delà de six jours, le nom du jour seul serait ambigu : il porte son numéro', () => {
    expect(said({ kind: 'uncaught_meals', count: 3, oldest_day: day(-7), newest_day: day(-2) }).text).toBe('Depuis dimanche 8, 3 repas pas notés. On les rattrape\u202f?')
  })

  it('5. un repas à remplir d’ici demain soir, après le prochain repas prévu', () => {
    const bubble = { kind: 'empty_meal_ahead' as const, empty: lunch(1), next_planned: { ...dinner(0), plan: portion('lasagnes') } }
    expect(said(bubble)).toEqual({ strong: 'Ce soir\u202f: lasagnes.', text: 'Ce soir\u202f: lasagnes. Et demain midi, tu manges où\u202f?' })
    expect(said({ ...bubble, next_planned: { ...lunch(1), plan: other('Resto') }, empty: dinner(1) }).text).toBe('Demain midi\u202f: Resto. Et demain soir, tu manges où\u202f?')
    expect(said({ ...bubble, next_planned: null, empty: dinner(0) })).toEqual({ strong: 'Ce soir, tu manges où\u202f?', text: 'Ce soir, tu manges où\u202f?' })
  })

  it('6. rien à faire : le prochain repas et jusqu’où c’est prévu', () => {
    const bubble = { kind: 'all_set' as const, next: { ...dinner(0), plan: portion('lasagnes') }, covered_until: dinner(4) }
    expect(said(bubble)).toEqual({ strong: 'Ce soir\u202f: lasagnes.', text: 'Ce soir\u202f: lasagnes. C’est prévu jusqu’à jeudi soir.' })
    expect(said({ ...bubble, covered_until: null }).text).toBe('Ce soir\u202f: lasagnes.')
    // le nom court d'un plat garde sa majuscule de fiche ; au milieu de la phrase, il la perd, comme sur la tuile de l'accueil
    expect(said({ ...bubble, next: { ...dinner(0), plan: portion('Ratatouille') } }).strong).toBe('Ce soir\u202f: ratatouille.')
    expect(said({ kind: 'empty_meal_ahead', empty: lunch(1), next_planned: { ...dinner(0), plan: portion('Ratatouille') } }).strong).toBe('Ce soir\u202f: ratatouille.')
    // « pas là » toute la semaine : rien de prévu à manger, mais tout est couvert
    expect(said({ ...bubble, next: null })).toEqual({ strong: 'C’est prévu jusqu’à jeudi soir.', text: 'C’est prévu jusqu’à jeudi soir.' })
    expect(said({ ...bubble, next: null, covered_until: null })).toEqual({ strong: 'Rien à faire pour l’instant.', text: 'Rien à faire pour l’instant.' })
  })
})

describe('les étiquettes d’une carte (§ 5)', () => {
  it('disent le soir où sortir la part, puis l’état de la part', () => {
    expect(labelText({ code: 'to_take_out', day: day(1) }, TODAY)).toBe('à sortir demain soir')
    expect(labelText({ code: 'to_take_out', day: day(0) }, TODAY)).toBe('à sortir ce soir')
    expect(labelText({ code: 'to_take_out', day: day(1) }, day(-1))).toBe('à sortir lundi soir')
    expect(labelText({ code: 'still_frozen' }, TODAY)).toBe('encore congelée')
    expect(labelText({ code: 'eat_today' }, TODAY)).toBe('à manger aujourd’hui')
    expect(labelText({ code: 'taken_out' }, TODAY)).toBe('sortie')
    expect(labelText({ code: 'eaten' }, TODAY)).toBe('mangé')
  })
})

describe('les mots du monde (§ 4.1)', () => {
  it('aucun texte de la semaine ne dit « portion », « stock », « cycle » ni « créneau »', () => {
    // Les textes, pas les identifiants : seules les chaînes du catalogue comptent.
    const source = readFileSync(resolve(process.cwd(), 'src/textes/week.ts'), 'utf8')
    const strings = [...source.matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map((match) => match[1] ?? match[2])
    expect(strings.length).toBeGreaterThan(30)
    expect(strings.filter((text) => /portion|stock|cycle|créneau/i.test(text ?? ''))).toEqual([])
  })
})
