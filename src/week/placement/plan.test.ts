import { describe, expect, it } from 'vitest'
import { assignment, DISHES, proposal, together } from '../../test/placement'
import { day, LEA, portion, SAM, TODAY, week } from '../../test/week'
import { cardKey } from '../entries'
import { answerHolds, mergeWritten, placementHolds, previewWeek, proposedKey } from './plan'

const mealOf = (shown: ReturnType<typeof week>, offset: number, kind: 'lunch' | 'dinner') =>
  shown.days.find((candidate) => candidate.day === day(offset))?.meals.find((meal) => meal.meal === kind)

describe('previewWeek : la semaine telle que la proposition la remplirait', () => {
  it('prévoit chaque case visée avec sa part, et regroupe les convives d’un plat sur une carte', () => {
    const before = week()
    const { week: shown, proposed } = previewWeek(before, proposal({ assignments: together(1, 'gratin') }))

    const dinner = mealOf(shown, 1, 'dinner')
    const gratin = { kind: 'portion', dish: { ...DISHES.gratin, image_id: null }, portion_id: expect.any(String), for_person_id: null, label: 'gratin' }
    expect(dinner?.slots.map((slot) => [slot.person_id, slot.state, slot.plan])).toEqual([
      [SAM, 'planned', gratin],
      [LEA, 'planned', gratin],
    ])
    expect(dinner?.cards).toEqual([{ kind: 'portion', dish_id: DISHES.gratin.dish_id, person_ids: [SAM, LEA], from_other: [], label: null }])
    expect([...proposed]).toEqual([proposedKey(day(1), 'dinner', cardKey(dinner!.cards[0]!))])
  })

  it('dit qui mange la part de l’autre, et sépare deux plats d’un même repas', () => {
    const shown = previewWeek(
      week(),
      proposal({
        assignments: [
          assignment(2, 'curry', { kind: 'other', for_person_id: LEA, portion_state: 'freezer' }),
          assignment(2, 'chili', { person_id: LEA, kind: 'own', for_person_id: LEA }),
        ],
      }),
    ).week

    expect(mealOf(shown, 2, 'dinner')?.cards).toEqual([
      { kind: 'portion', dish_id: DISHES.curry.dish_id, person_ids: [SAM], from_other: [SAM], label: { code: 'to_take_out', day: day(1) } },
      { kind: 'portion', dish_id: DISHES.chili.dish_id, person_ids: [LEA], from_other: [], label: null },
    ])
  })

  it('une part du congélateur dit déjà quand la sortir, comme la semaine écrite : la veille, ou « encore congelée » le jour même', () => {
    const shown = previewWeek(
      week(),
      proposal({
        assignments: [
          assignment(3, 'curry', { portion_state: 'freezer' }),
          assignment(3, 'curry', { person_id: LEA }),
          assignment(0, 'chili', { portion_state: 'freezer' }),
        ],
      }),
    ).week

    // Deux parts d'un plat ne font une carte que sous la même étiquette.
    expect(mealOf(shown, 3, 'dinner')?.cards).toEqual([
      { kind: 'portion', dish_id: DISHES.curry.dish_id, person_ids: [SAM], from_other: [], label: { code: 'to_take_out', day: day(2) } },
      { kind: 'portion', dish_id: DISHES.curry.dish_id, person_ids: [LEA], from_other: [], label: null },
    ])
    expect(mealOf(shown, 0, 'dinner')?.cards).toEqual([{ kind: 'portion', dish_id: DISHES.chili.dish_id, person_ids: [SAM], from_other: [], label: { code: 'still_frozen' } }])
  })

  it('rejoint la carte d’un plat déjà prévu à ce repas sous la même étiquette de sortie', () => {
    const curry = portion('curry', { dish_id: DISHES.curry.dish_id })
    const label = { code: 'to_take_out', day: day(1) } as const
    const before = week({ meals: { 2: { dinner: [{ people: [LEA], state: 'planned', plan: curry, label }] } } })
    const { week: shown } = previewWeek(before, proposal({ assignments: [assignment(2, 'curry', { portion_state: 'freezer' })] }))

    expect(mealOf(shown, 2, 'dinner')?.cards).toEqual([{ kind: 'portion', dish_id: DISHES.curry.dish_id, person_ids: [SAM, LEA], from_other: [], label }])
  })

  it('rejoint la carte sans étiquette d’un plat déjà prévu à ce repas', () => {
    const lasagnes = portion('lasagnes', { dish_id: DISHES.lasagnes.dish_id })
    const before = week({ meals: { 1: { lunch: [{ people: [LEA], state: 'planned', plan: lasagnes }] } } })
    const { week: shown, proposed } = previewWeek(before, proposal({ assignments: [assignment(1, 'lasagnes', { meal: 'lunch' })] }))

    expect(mealOf(shown, 1, 'lunch')?.cards).toEqual([{ kind: 'portion', dish_id: DISHES.lasagnes.dish_id, person_ids: [SAM, LEA], from_other: [], label: null }])
    expect(proposed.size).toBe(1)
  })

  it('ne touche ni la semaine lue, ni les repas que la proposition ne vise pas', () => {
    const before = week()
    const copy = structuredClone(before)
    const { week: shown } = previewWeek(before, proposal())

    expect(before).toEqual(copy)
    expect(mealOf(shown, 0, 'lunch')).toEqual(mealOf(before, 0, 'lunch'))
    expect(mealOf(shown, 5, 'dinner')).toEqual(mealOf(before, 5, 'dinner'))
  })
})

describe('mergeWritten : la semaine après une écriture du placement', () => {
  const patchOf = (shown: ReturnType<typeof week>) => ({
    today: shown.today,
    server_now: `${shown.today}T20:00:00Z`,
    valid_until: `${shown.today}T23:30:00Z`,
    people: shown.people,
    days: shown.days.filter((candidate) => candidate.day >= shown.today && candidate.day <= day(6, shown.today)),
    bubble: { kind: 'all_set' as const, next: null, covered_until: null },
  })

  it('remplace les jours rendus, la bulle, l’horloge et les parts neuves ; garde les jours d’avant', () => {
    const before = week({ bubble: { kind: 'fresh_portions', count: 10 }, fresh: { count: 10, cursor: 'curseur-1' } })
    const after = previewWeek(before, proposal()).week
    const merged = mergeWritten(before, { week_patch: patchOf(after), fresh: { count: 0, cursor: 'curseur-2' } })

    expect(merged).toEqual({
      ...after,
      server_now: `${TODAY}T20:00:00Z`,
      valid_until: `${TODAY}T23:30:00Z`,
      bubble: { kind: 'all_set', next: null, covered_until: null },
      fresh: { count: 0, cursor: 'curseur-2' },
    })
  })

  it('ne fusionne rien quand le jour a tourné : la semaine est à relire', () => {
    const tomorrow = week({ today: day(1) })

    expect(mergeWritten(week(), { week_patch: patchOf(tomorrow), fresh: tomorrow.fresh })).toBeNull()
  })
})

describe('les vérifications d’une écriture restée sans réponse', () => {
  it('un placement est fait quand chaque case visée porte sa part', () => {
    const placed = together(1, 'gratin')
    const done = previewWeek(week(), proposal({ assignments: placed })).week
    const halfDone = previewWeek(week(), proposal({ assignments: placed.slice(0, 1) })).week

    expect(placementHolds(done, placed)).toBe(true)
    expect(placementHolds(halfDone, placed)).toBe(false)
    expect(placementHolds(week(), placed)).toBe(false)
  })

  it('une réponse est faite quand les parts neuves ne sont plus celles qu’elle a vues', () => {
    expect(answerHolds(week({ fresh: { count: 10, cursor: 'curseur-1' } }), 'curseur-1')).toBe(false)
    expect(answerHolds(week({ fresh: { count: 0, cursor: 'curseur-2' } }), 'curseur-1')).toBe(true)
  })
})
