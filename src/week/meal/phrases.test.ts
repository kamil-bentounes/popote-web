import { describe, expect, it } from 'vitest'
import { ErreurApi } from '../../api/erreurs'
import { MealRefused, type MealChange, type MealConsequence, type RefusalCode } from '../../api/ressources/meals'
import type { components } from '../../api/schema'
import type { Phrase } from '../../textes/budget'
import { DISHES } from '../../test/placement'
import { day, LEA, SAM, TODAY, week } from '../../test/week'
import { changePhrase, refusalPhrase, touchedByChange, type ChangeContext } from './phrases'

// Ce que les écrans ne montrent pas d'eux-mêmes : un plat ou un membre que la semaine ne connaît plus, un refus incomplet.

type Problem = components['schemas']['ProblemeDuChangement']

const OLD_MEMBER = '00000000-0000-4000-8000-0000000000f9'
const context: ChangeContext = {
  today: TODAY,
  me: SAM,
  people: week().people,
  dishNames: new Map([
    [DISHES.gratin.dish_id, 'gratin'],
    [DISHES.chili.dish_id, 'chili'],
  ]),
}
const change: MealChange = { id: 'c1', day: day(2), meal: 'dinner', persons: [] }
const text = ({ before = '', strong, after = '' }: Phrase) => `${before}${strong}${after}`
const said = (consequences: MealConsequence[]) => {
  const phrase = changePhrase(consequences, change, context)
  return phrase === null ? null : text(phrase)
}
function refused(refusal: RefusalCode, fields: Pick<Problem, 'person_ids' | 'dish_id' | 'due_on'> = {}) {
  const problem: Problem = { type: `https://notre-popote.fr/problemes/${refusal}`, title: refusal, status: 409, code: refusal, detail: refusal, instance: 'req-1', ...fields }
  const error = new ErreurApi({ status: problem.status, title: problem.title, code: problem.code })
  return text(refusalPhrase(new MealRefused(error, refusal, problem), touchedByChange(change), context))
}

describe('ce que Popote dit d’un changement fait (§ 5.2)', () => {
  it('la part à sortir d’abord, puis la part restée, puis la part libérée', () => {
    const takeOut = { code: 'take_out_needed', dish_id: DISHES.chili.dish_id, day: day(2), meal: 'dinner', take_out_on: day(1) } as const
    const stays = { code: 'part_stays_in_fridge', dish_id: DISHES.gratin.dish_id, person_id: LEA } as const
    const released = { code: 'part_released', dish_id: DISHES.gratin.dish_id, person_id: SAM } as const

    expect(said([released, stays, takeOut])).toBe('Chili mardi soir. À sortir demain soir, du coup.')
    expect(said([released, stays])).toBe('Léa ne mange pas là mardi\u202f? Sa part de gratin reste au frigo.')
    expect(said([released])).toBe('Ta part de gratin redevient libre.')
    expect(said([])).toBeNull()
  })

  it('un plat que la semaine ne nomme pas, ou un ancien membre, ne se dit pas : la phrase suivante le remplace', () => {
    const unknownDish = '00000000-0000-4000-8000-0000000000e9'

    expect(said([{ code: 'take_out_needed', dish_id: unknownDish, day: day(2), meal: 'dinner', take_out_on: day(1) }])).toBeNull()
    expect(said([{ code: 'part_stays_in_freezer', dish_id: unknownDish, person_id: LEA }, { code: 'part_released', dish_id: DISHES.gratin.dish_id, person_id: LEA }])).toBe(
      'La part de gratin de Léa redevient libre.',
    )
    expect(said([{ code: 'part_released', dish_id: DISHES.chili.dish_id, person_id: OLD_MEMBER }])).toBeNull()
  })

  it('nos deux parts d’un même plat se disent ensemble, pas deux de plats différents', () => {
    expect(
      said([
        { code: 'part_released', dish_id: DISHES.gratin.dish_id, person_id: SAM },
        { code: 'part_released', dish_id: DISHES.gratin.dish_id, person_id: LEA },
      ]),
    ).toBe('Vos parts de gratin redeviennent libres.')
    expect(
      said([
        { code: 'part_released', dish_id: DISHES.gratin.dish_id, person_id: LEA },
        { code: 'part_released', dish_id: DISHES.chili.dish_id, person_id: SAM },
      ]),
    ).toBe('La part de gratin de Léa redevient libre.')
  })
})

describe('ce que Popote dit d’un changement refusé (§ 5.2)', () => {
  it('sans les convives, le plat ou la date que le refus devrait porter, la phrase tient debout', () => {
    expect(refused('repas_note')).toBe('Pas possible pour ce repas.')
    expect(refused('plus_de_part')).toBe('Pas possible pour ce repas.')
    expect(refused('plus_de_part', { person_ids: [LEA] })).toBe('Il n’y a plus de part pour Léa.')
    expect(refused('trop_tard', { dish_id: DISHES.gratin.dish_id })).toBe('Pas possible pour ce repas.')
    expect(refused('trop_tard', { due_on: day(1) })).toBe('Trop tard pour les parts\u202f: elles sont à manger avant demain.')
  })

  it('un ancien membre ne se nomme pas', () => {
    expect(refused('repas_note', { person_ids: [OLD_MEMBER, LEA] })).toBe('Pas possible pour Léa.')
    expect(refused('semaine_changee')).toBe('Ce repas vient de changer. Regarde, et réessaie.')
  })
})
