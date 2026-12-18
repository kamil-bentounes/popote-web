import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { FridgeBubble } from '../api/ressources/fridge'
import { day } from '../test/week'
import { dish, door, fridgeView, HOUSEHOLD, LEA, NOW, portionIds, product, SAM } from '../test/fridge'
import { bubblePhrase, dishTags, doorWord, mealsLeft, productText, urgencyTone, urgencyWord, type Reader } from './phrases'

const SAM_READS = { me: SAM, members: HOUSEHOLD.members }
const said = (bubble: FridgeBubble, view: Parameters<typeof fridgeView>[0] = {}, reader: Reader = SAM_READS) => {
  const { before = '', strong, after = '' } = bubblePhrase(fridgeView({ bubble, ...view }), reader)
  return { strong, text: `${before}${strong}${after}` }
}
const IDS = { dish_id: 'd1', portion_ids: portionIds(1) }

describe('le mot de la porte (§ 8)', () => {
  it('dit le plat seul, ou les parts et les plats', () => {
    expect(doorWord(door({ portions: 12, dishes: 1, single_dish: { portions: 12, short_name: 'chili' } }))).toBe('12 parts de chili')
    expect(doorWord(door())).toBe('22 parts, 4 plats')
    expect(doorWord(door({ portions: 1, dishes: 1, single_dish: { portions: 1, short_name: 'omelette' } }))).toBe('1 part d’omelette')
    expect(doorWord(door({ state: 'empty', portions: 0, dishes: 0 }))).toBe('Vide')
  })

  it('dit les parts à sortir, et « à jeter » passe avant', () => {
    expect(doorWord(door({ state: 'to_take_out', to_take_out: 2 }))).toBe('22 parts, 2 à sortir')
    expect(doorWord(door({ state: 'to_take_out', portions: 12, dishes: 1, single_dish: { portions: 12, short_name: 'chili' }, to_take_out: 2 }))).toBe(
      '12 parts de chili, 2 à sortir',
    )
    expect(doorWord(door({ state: 'to_discard', portions: 21, to_discard: 1, to_take_out: 2 }))).toBe('21 parts, 1 à jeter')
  })

  it('ne compte pas une part à jeter : sans autre part, il ne dit qu’elle', () => {
    expect(doorWord(door({ state: 'to_discard', portions: 0, dishes: 0, to_discard: 1 }))).toBe('1 à jeter')
    // Une réponse qui dirait « ok » sans une part n'écrit pas « 0 part » sur la porte.
    expect(doorWord(door({ portions: 0, dishes: 0 }))).toBe('Vide')
  })
})

describe('les mots de l’urgence (§ 4.3)', () => {
  it('au frigo, du plus loin au plus pressé', () => {
    expect(urgencyWord({ code: 'days_left', days: 4 })).toBe('encore 4 jours')
    expect(urgencyWord({ code: 'last_day_tomorrow' })).toBe('demain dernier délai')
    expect(urgencyWord({ code: 'eat_today' })).toBe('à manger aujourd’hui')
    expect(urgencyWord({ code: 'to_discard', since: day(-1) })).toBe('à jeter')
  })

  it('au congélateur, la date, puis les jours qui restent', () => {
    expect(urgencyWord({ code: 'freezer_until', until: '2027-02-13' })).toBe('avant le 13 février')
    expect(urgencyWord({ code: 'freezer_until', until: '2026-12-01' })).toBe('avant le 1er décembre')
    expect(urgencyWord({ code: 'finish_within', days: 5 })).toBe('à finir sous 5 jours')
    expect(urgencyWord({ code: 'finish_within', days: 1 })).toBe('à finir sous 1 jour')
  })

  it('sortie du congélateur, le jour même et le lendemain', () => {
    expect(urgencyWord({ code: 'taken_out_today' })).toBe('sortie aujourd’hui, à manger demain')
    expect(urgencyWord({ code: 'taken_out_yesterday' })).toBe('sortie hier, à manger aujourd’hui')
  })

  it('la couleur confirme le mot : rose pour « à jeter », jaune pour le dernier jour, rien sinon', () => {
    expect(urgencyTone({ code: 'to_discard', since: day(-1) })).toBe('discard')
    expect(urgencyTone({ code: 'eat_today' })).toBe('last_day')
    expect(urgencyTone({ code: 'taken_out_yesterday' })).toBe('last_day')
    expect(urgencyTone({ code: 'finish_within', days: 1 })).toBe('last_day')
    expect(urgencyTone({ code: 'finish_within', days: 2 })).toBeNull()
    expect(urgencyTone({ code: 'last_day_tomorrow' })).toBeNull()
    expect(urgencyTone({ code: 'days_left', days: 3 })).toBeNull()
    expect(urgencyTone({ code: 'freezer_until', until: '2027-02-13' })).toBeNull()
    expect(urgencyTone({ code: 'taken_out_today' })).toBeNull()
  })
})

describe('la bulle du frigo (§ 8), au mot près', () => {
  it('1. des parts à jeter : combien, le plat, depuis quand', () => {
    const discard = { kind: 'discard' as const, ...IDS, dish_short_name: 'lasagnes', due_on: '2026-11-14', origin: 'fridge' as const, taken_out_on: null }
    expect(said(discard)).toEqual({ strong: 'Une part de lasagnes', text: 'Une part de lasagnes périmée depuis le 14 novembre\u202f: à jeter.' })
    expect(said({ ...discard, portion_ids: portionIds(2) }).text).toBe('2 parts de lasagnes périmées depuis le 14 novembre\u202f: à jeter.')
    expect(said({ ...discard, origin: 'freezer', due_on: '2026-12-01', dish_short_name: 'omelette' }).text).toBe(
      'Une part d’omelette périmée depuis le 1er décembre\u202f: à jeter.',
    )
  })

  it('1. une part sortie du congélateur : décongelée depuis le jour de sa sortie', () => {
    const discard = { kind: 'discard' as const, ...IDS, dish_short_name: 'chili', due_on: '2026-11-07', origin: 'taken_out' as const, taken_out_on: '2026-11-05' }
    expect(said(discard)).toEqual({ strong: 'Une part de chili', text: 'Une part de chili décongelée depuis le 5 novembre\u202f: à jeter.' })
    expect(said({ ...discard, portion_ids: portionIds(3) }).text).toBe('3 parts de chili décongelées depuis le 5 novembre\u202f: à jeter.')
  })

  it('1. une part à jeter depuis le jour même : « depuis aujourd’hui », pas sa date', () => {
    const discard = { kind: 'discard' as const, ...IDS, dish_short_name: 'œufs cocotte', due_on: day(0), origin: 'fridge' as const, taken_out_on: null }
    expect(said(discard).text).toBe('Une part d’œufs cocotte périmée depuis aujourd’hui\u202f: à jeter.')
    expect(said({ ...discard, origin: 'taken_out', taken_out_on: day(0) }).text).toBe('Une part d’œufs cocotte décongelée depuis aujourd’hui\u202f: à jeter.')
    expect(said({ ...discard, due_on: day(-1) }).text).toBe('Une part d’œufs cocotte périmée depuis le 14 novembre\u202f: à jeter.')
  })

  it('1. une part liée à un repas passé : « Tu l’as mangée » et toujours le nom du jour, même hier', () => {
    const ask = { kind: 'ask_eaten' as const, ...IDS, dish_short_name: 'lasagnes', meal: { day: day(-4), meal: 'dinner' as const }, person_id: SAM, slot_version: 1 }
    expect(said(ask)).toEqual({ strong: 'Tu l’as mangée mercredi soir\u202f?', text: 'Tu l’as mangée mercredi soir\u202f? Ta part de lasagnes est à jeter.' })
    expect(said({ ...ask, meal: { day: day(-1), meal: 'lunch' } }).strong).toBe('Tu l’as mangée samedi midi\u202f?')
    expect(said({ ...ask, portion_ids: portionIds(2), dish_short_name: 'omelette' }).text).toBe(
      'Tu les as mangées mercredi soir\u202f? Tes 2 parts d’omelette sont à jeter.',
    )
  })

  it('1. la part d’un repas de l’autre membre : la question le nomme, elle ne dit pas « Tu »', () => {
    const ask = { kind: 'ask_eaten' as const, ...IDS, dish_short_name: 'lasagnes', meal: { day: day(-4), meal: 'dinner' as const }, person_id: LEA, slot_version: 1 }
    expect(said(ask)).toEqual({ strong: 'Léa l’a mangée mercredi soir\u202f?', text: 'Léa l’a mangée mercredi soir\u202f? Sa part de lasagnes est à jeter.' })
    expect(said({ ...ask, portion_ids: portionIds(2), dish_short_name: 'omelette' }).text).toBe(
      'Léa les a mangées mercredi soir\u202f? Ses 2 parts d’omelette sont à jeter.',
    )
    // Les membres pas encore lus, ou l'autre sans prénom : ni « Tu » ni un nom inventé.
    expect(said(ask, {}, { me: SAM, members: undefined }).text).toBe('L’autre membre l’a mangée mercredi soir\u202f? Sa part de lasagnes est à jeter.')
    expect(said(ask, {}, { me: SAM, members: HOUSEHOLD.members.map((member) => ({ ...member, first_name: null })) }).strong).toBe(
      'L’autre membre l’a mangée mercredi soir\u202f?',
    )
    expect(said(ask, {}, { me: LEA, members: undefined }).strong).toBe('Tu l’as mangée mercredi soir\u202f?')
  })

  it('2. des parts à sortir : toutes, pour le repas qu’elles attendent', () => {
    const takeOut = { kind: 'take_out' as const, dish_id: 'd1', portion_ids: portionIds(2), dish_short_name: 'curry', for: { day: day(1), meal: 'lunch' as const } }
    expect(said(takeOut).text).toBe('Sors 2 parts de curry pour demain midi.')
    expect(said({ ...takeOut, portion_ids: portionIds(1), dish_short_name: 'osso buco', for: { day: day(2), meal: 'dinner' } }).text).toBe(
      'Sors une part d’osso buco pour mardi soir.',
    )
  })

  it('2. le jour se lit à Paris, depuis l’heure que donne l’API : à 0 h 30 lundi, lundi midi est « ce midi »', () => {
    const takeOut = { kind: 'take_out' as const, dish_id: 'd1', portion_ids: portionIds(2), dish_short_name: 'curry', for: { day: day(1), meal: 'lunch' as const } }
    expect(said(takeOut, { server_now: '2026-11-15T23:30:00Z' }).text).toBe('Sors 2 parts de curry pour ce midi.')
    expect(said(takeOut, { server_now: NOW }).text).toBe('Sors 2 parts de curry pour demain midi.')
  })

  it('3. une part prévue qui attend son sort : ce qui a été noté à la place', () => {
    const fate = {
      kind: 'ask_fate' as const,
      ...IDS,
      dish_short_name: 'lasagnes',
      freeze: 'yes' as const,
      freeze_refusal: null,
      meal: { day: day(0), meal: 'lunch' as const },
      person_id: SAM,
      portion_version: 1,
    }
    expect(said({ ...fate, noted: 'eaten_other' })).toEqual({ strong: 'Et ta part de lasagnes\u202f?', text: 'Et ta part de lasagnes\u202f? Tu as mangé autre chose.' })
    expect(said({ ...fate, noted: 'nothing_eaten' }).text).toBe('Et ta part de lasagnes\u202f? Tu n’as rien mangé.')
    expect(said({ ...fate, noted: null, dish_short_name: 'endives' }).text).toBe('Et ta part d’endives\u202f?')
    expect(said({ ...fate, noted: null, portion_ids: portionIds(2) }).text).toBe('Et tes 2 parts de lasagnes\u202f?')
  })

  it('3. la part prévue au repas de l’autre membre : la question le nomme', () => {
    const fate = {
      kind: 'ask_fate' as const,
      ...IDS,
      dish_short_name: 'lasagnes',
      freeze: 'yes' as const,
      freeze_refusal: null,
      meal: { day: day(0), meal: 'lunch' as const },
      person_id: LEA,
      portion_version: 1,
    }
    expect(said({ ...fate, noted: 'eaten_other' })).toEqual({
      strong: 'Et la part de lasagnes de Léa\u202f?',
      text: 'Et la part de lasagnes de Léa\u202f? Léa a mangé autre chose.',
    })
    expect(said({ ...fate, noted: 'nothing_eaten', portion_ids: portionIds(2) }).text).toBe('Et les 2 parts de lasagnes de Léa\u202f? Léa n’a rien mangé.')
    expect(said({ ...fate, noted: 'nothing_eaten' }, {}, { me: SAM, members: undefined }).text).toBe(
      'Et la part de lasagnes de l’autre membre\u202f? L’autre membre n’a rien mangé.',
    )
  })

  it('4. des parts à manger aujourd’hui', () => {
    expect(said({ kind: 'eat_today', ...IDS, dish_short_name: 'gratin' })).toEqual({ strong: '1 part de gratin', text: '1 part de gratin à manger aujourd’hui.' })
    expect(said({ kind: 'eat_today', ...IDS, portion_ids: portionIds(2), dish_short_name: 'gratin' }).text).toBe('2 parts de gratin à manger aujourd’hui.')
  })

  it('5. rien à faire : les parts du foyer (celles de la porte, congélateur compris), et « Rien à sortir. » quand on arrive par le rappel', () => {
    expect(said({ kind: 'all_fresh' })).toEqual({ strong: '22 parts en réserve.', text: '22 parts en réserve. Rien à jeter\u202f!' })
    expect(said({ kind: 'nothing_to_take_out' }).text).toBe('22 parts en réserve. Rien à sortir.')
    expect(said({ kind: 'all_fresh' }, { door: door({ portions: 1, dishes: 1 }) }).text).toBe('Une part en réserve. Rien à jeter\u202f!')
    expect(said({ kind: 'all_fresh' }, { door: door({ state: 'empty', portions: 0, dishes: 0 }) }).text).toBe('Le frigo est vide.')
    expect(said({ kind: 'nothing_to_take_out' }, { door: door({ state: 'empty', portions: 0, dishes: 0 }) }).text).toBe('Le frigo est vide. Rien à sortir.')
  })

  it('5. sans part mais avec des produits au frigo : la bulle ne dit pas le frigo vide au-dessus de ses produits', () => {
    const noPortion = { door: door({ state: 'empty', portions: 0, dishes: 0 }), fridge: { products: [product('Jambon blanc')] } }
    expect(said({ kind: 'all_fresh' }, noPortion).text).toBe('Aucune part en réserve.')
    expect(said({ kind: 'nothing_to_take_out' }, noPortion).text).toBe('Aucune part en réserve. Rien à sortir.')
    expect(said({ kind: 'all_fresh' }, { ...noPortion, fridge: {}, freezer: { products: [product('Petits pois')] } }).text).toBe('Le frigo est vide.')
  })
})

describe('une carte de plat (§ 8)', () => {
  it('porte ses étiquettes : les parts à jeter, puis celles à sortir et le soir où les sortir', () => {
    const today = '2026-11-15'
    expect(dishTags(dish('curry', { take_out: { count: 2, day: day(2) } }), today)).toEqual([{ kind: 'take_out', text: '2 à sortir mardi soir' }])
    expect(dishTags(dish('curry', { take_out: { count: 1, day: day(0) } }), today)).toEqual([{ kind: 'take_out', text: '1 à sortir ce soir' }])
    expect(dishTags(dish('lasagnes', { to_discard: 1, take_out: { count: 2, day: day(1) } }), today)).toEqual([
      { kind: 'discard', text: '1 à jeter' },
      { kind: 'take_out', text: '2 à sortir demain soir' },
    ])
    expect(dishTags(dish('gratin'), today)).toEqual([])
  })

  it('un plat dont toutes les parts sont à jeter le dit par son compte, sans étiquette qui le redit', () => {
    expect(dishTags(dish('gratin', { portions: 0, to_discard: 1, urgency: { code: 'to_discard', since: day(-1) } }), '2026-11-15')).toEqual([])
  })
})

describe('les repas qu’un geste vide (§ 9)', () => {
  const today = '2026-11-15'
  const left = (...meals: [number, 'lunch' | 'dinner', string][]) =>
    mealsLeft(
      meals.map(([offset, meal, person_id]) => ({ day: day(offset), meal, person_id })),
      today,
      HOUSEHOLD.members,
    )

  it('aujourd’hui et demain se disent comme le jeton de la part : « ce soir », « demain soir »', () => {
    expect(left([0, 'dinner', SAM])).toBe('de ce soir')
    expect(left([0, 'dinner', LEA])).toBe('du repas de ce soir de Léa')
    expect(left([1, 'dinner', SAM], [1, 'dinner', LEA])).toBe('de votre repas de demain soir')
    expect(left([-1, 'lunch', LEA])).toBe('du repas d’hier midi de Léa')
  })

  it('les autres jours, par leur nom', () => {
    expect(left([4, 'dinner', SAM])).toBe('de jeudi soir')
    expect(left([4, 'dinner', LEA])).toBe('du jeudi soir de Léa')
    expect(left([4, 'lunch', SAM], [4, 'lunch', LEA])).toBe('de votre jeudi midi')
  })
})

describe('une étiquette de produit (§ 8)', () => {
  it('dit le nom, puis la quantité et son unité quand il y en a', () => {
    expect(productText(product('Épinards', { quantity: 800, unit: 'g' }))).toBe('Épinards 800\u00a0g')
    expect(productText(product('Skyr', { quantity: 3, unit: 'pots' }))).toBe('Skyr 3\u00a0pots')
    expect(productText(product('Farine', { quantity: 1.5, unit: 'kg' }))).toBe('Farine 1,5\u00a0kg')
    expect(productText(product('Œufs', { quantity: 6 }))).toBe('Œufs 6')
    expect(productText(product('Huile d’olive'))).toBe('Huile d’olive')
  })

  it('accorde une unité d’un mot à sa quantité, jamais un symbole ni une unité de plusieurs mots', () => {
    expect(productText(product('Skyr', { quantity: 4, unit: 'pot' }))).toBe('Skyr 4\u00a0pots')
    expect(productText(product('Skyr', { quantity: 1.5, unit: 'pot' }))).toBe('Skyr 1,5\u00a0pot')
    expect(productText(product('Noix', { quantity: 2, unit: 'noix' }))).toBe('Noix 2\u00a0noix')
    expect(productText(product('Lait', { quantity: 2, unit: 'L' }))).toBe('Lait 2\u00a0L')
    expect(productText(product('Sucre', { quantity: 3, unit: 'c. à s.' }))).toBe('Sucre 3\u00a0c. à s.')
  })

  it('ne dit pas l’unité des pièces (« u » de l’API) : « Œuf 2 », pas « Œuf 2 us »', () => {
    expect(productText(product('Œuf', { quantity: 2, unit: 'u' }))).toBe('Œuf 2')
    expect(productText(product('Bicarbonate de soude', { quantity: 1, unit: 'U' }))).toBe('Bicarbonate de soude 1')
  })
})

describe('les mots du monde (§ 4.1)', () => {
  it('aucun texte du frigo ne dit « portion », « stock », « cycle », « créneau » ni « inventaire »', () => {
    // Les textes, pas les identifiants : seules les chaînes du catalogue comptent.
    const source = readFileSync(resolve(process.cwd(), 'src/textes/fridge.ts'), 'utf8')
    const strings = [...source.matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map((match) => match[1] ?? match[2])
    expect(strings.length).toBeGreaterThan(30)
    expect(strings.filter((text) => /portion|stock|cycle|créneau|inventaire/i.test(text ?? ''))).toEqual([])
  })
})
