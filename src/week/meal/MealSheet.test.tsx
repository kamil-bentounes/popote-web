import { focusManager, onlineManager } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MealChanged, MealChoice } from '../../api/ressources/meals'
import type { Week } from '../../api/ressources/week'
import { estCleIdempotence } from '../../api/idempotence'
import type { Phrase } from '../../textes/budget'
import { etats } from '../../textes/etats'
import { week as texts } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { refusal, weekPatchOf } from '../../test/meals'
import { DISHES, proposal } from '../../test/placement'
import { API, bubbleText, ME, mountWeek, plain } from '../../test/week-screen'
import { day, LEA, other, portion, SAM, week, type Entry } from '../../test/week'
import { bubblePhrase } from '../phrases'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
})
afterAll(() => serveur.close())

const TUESDAY = day(2)
const gratin = portion('gratin', { dish_id: DISHES.gratin.dish_id })
const curry = portion('curry', { dish_id: DISHES.curry.dish_id })
const chili = portion('chili', { dish_id: DISHES.chili.dish_id })

/** La semaine avec, mardi soir, ce que le test y pose. */
const tuesdayDinner = (...entries: Entry[]) => week({ meals: { 2: { dinner: entries } } })

function choice(dish: keyof typeof DISHES, overrides: Partial<MealChoice> = {}): MealChoice {
  return {
    dish: { ...DISHES[dish], image_id: null },
    portion_id: DISHES[dish].dish_id.replace(/d(\d)$/, 'e$1'),
    place: 'fridge',
    portions: 2,
    due_on: day(4),
    urgency: { code: 'days_left', days: 4 },
    take_out_on: null,
    still_frozen: false,
    ...overrides,
  }
}

/** Ce que le serveur rend après un changement : la semaine d'aujourd'hui à dans six jours, telle que `after`. */
function changedFrom(after: Week, consequences: MealChanged['consequences'] = []): MealChanged {
  return { outcome: 'done', meals: [{ day: TUESDAY, meal: 'dinner' }], consequences, week_patch: weekPatchOf(after) }
}

type Sent = { key: string | null; body: Record<string, unknown> }

/**
 * La semaine et ses repas côté serveur : `before` à la lecture, les plats libres de `choices` dans l'ordre (le dernier ensuite), et
 * `changed` qui répond à chaque changement (par défaut : fait, la semaine devenue `after`, sans conséquence).
 */
function mealApi(options: { before: Week; after?: Week; choices?: (() => Response | Promise<Response>)[]; changed?: () => Response }) {
  const { before, after = before, choices = [() => HttpResponse.json({ choices: [choice('curry')] })] } = options
  const sent: Sent[] = []
  const choiceReads: URL[] = []
  // La semaine que l'API sert : celle d'après, une fois le changement écrit (un retour du réseau la relit).
  let served = before
  serveur.use(
    http.get(`${API}/me/week`, () => HttpResponse.json(served)),
    http.get(`${API}/meal-choices`, ({ request }) => {
      choiceReads.push(new URL(request.url))
      return choices[Math.min(choiceReads.length, choices.length) - 1]!()
    }),
    http.post(`${API}/meal-changes`, async ({ request }) => {
      sent.push({ key: request.headers.get('Idempotency-Key'), body: (await request.json()) as Record<string, unknown> })
      if (options.changed !== undefined) return options.changed()
      served = after
      return HttpResponse.json(changedFrom(after), { status: 201 })
    }),
  )
  return { sent, choiceReads }
}

async function opens() {
  const user = userEvent.setup()
  const rendu = mountWeek()
  await screen.findByRole('region', { name: 'mar. 17' })
  return { user, ...rendu }
}

type User = ReturnType<typeof userEvent.setup>

async function openMeal(user: User, row: string, title = 'Mardi soir') {
  await user.click(screen.getByRole('button', { name: row }))
  return screen.findByRole('dialog', { name: title })
}

const tap = (user: User, sheet: HTMLElement, name: string) => user.click(within(sheet).getByRole('button', { name }))
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
const forWhom = (sheet: HTMLElement) => within(sheet).getByRole('group', { name: texts.meal.forWhom })
const guests = (sent: Sent | undefined) => sent?.body.persons
const said = (phrase: Phrase) => plain(`${phrase.before ?? ''}${phrase.strong}${phrase.after ?? ''}`)

describe('Changer un repas : la feuille (§ 5.2)', () => {
  it('toucher un repas à venir ouvre sa feuille, au nom du moment ; un repas passé ou mangé ne s’ouvre pas', async () => {
    mealApi({
      before: week({
        lunchPassed: false,
        meals: { 0: { lunch: [{ people: [SAM, LEA], state: 'eaten', plan: curry, label: { code: 'eaten' } }] }, 2: { dinner: [{ people: [SAM, LEA], state: 'planned', plan: gratin }] } },
      }),
    })
    const { user, container } = await opens()
    // La bande des jours a aussi un bouton par jour : seules comptent ici les lignes des repas.
    const rows = () => within(screen.getByRole('region', { name: texts.days }))

    expect(rows().queryByRole('button', { name: /^dimanche 15, midi/ })).toBeNull()
    expect(rows().queryByRole('button', { name: /^samedi 14/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: texts.daysBefore }))
    expect(rows().getAllByText(/^samedi 14/).length).toBeGreaterThan(0)
    expect(rows().queryByRole('button', { name: /^samedi 14/ })).toBeNull()
    expect(await openMeal(user, 'dimanche 15, soir\u202f: rien de prévu', 'Ce soir')).toBeVisible()
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    await closed()

    const sheet = await openMeal(user, 'mardi 17, soir\u202f: gratin, pour Sam et Léa')

    expect(within(sheet).getByText('gratin')).toBeVisible()
    for (const name of [texts.meal.otherDish, texts.meal.otherThing, texts.meal.away, texts.meal.clear]) expect(within(sheet).getByRole('button', { name })).toBeVisible()
    expect(forWhom(sheet)).toBeVisible()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('le retour arrière du navigateur ferme la feuille et laisse sur la semaine ; fermée autrement, elle ne laisse pas de retour à faire', async () => {
    mealApi({ before: tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: gratin }) })
    const { user, router } = await opens()
    const row = 'mardi 17, soir\u202f: gratin, pour Sam et Léa'

    await openMeal(user, row)
    act(() => router.history.back())
    await closed()
    expect(router.state.location.pathname).toBe('/semaine')
    expect(screen.getByRole('button', { name: row })).toHaveFocus()

    fireEvent(await openMeal(user, row), new Event('cancel', { cancelable: true }))
    await closed()
    await waitFor(() => expect(router.history.canGoBack()).toBe(false))
    expect(router.state.location.pathname).toBe('/semaine')

    await tap(user, await openMeal(user, row), texts.meal.clear)
    await closed()
    await waitFor(() => expect(router.history.canGoBack()).toBe(false))
  })

  it('« Vider » n’est offert qu’à un repas prévu ou « pas là » ; « Pour qui ? » ni seul au foyer, ni sur le repas vide d’un seul', async () => {
    mealApi({ before: week({ meals: { 2: { dinner: [{ people: [SAM], state: 'planned', plan: gratin }] } } }) })
    const { user } = await opens()

    const empty = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu, pour Léa')
    expect(within(empty).queryByRole('button', { name: texts.meal.clear })).toBeNull()
    expect(within(empty).queryByRole('group', { name: texts.meal.forWhom })).toBeNull()
    fireEvent(empty, new Event('cancel', { cancelable: true }))
    await closed()
    await user.click(screen.getByRole('button', { name: texts.onlyMe }))

    const alone = await openMeal(user, 'mardi 17, soir\u202f: gratin')

    expect(within(alone).getByRole('button', { name: texts.meal.clear })).toBeVisible()
    expect(within(alone).queryByRole('group', { name: texts.meal.forWhom })).toBeNull()
  })
})

describe('Changer un repas : un autre plat (§ 5.2)', () => {
  it('les plats libres avec leur mot ; à deux, le serveur choisit les parts, et Popote dit quand sortir', async () => {
    const after = tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: chili, label: { code: 'to_take_out', day: day(1) } })
    const api = mealApi({
      before: week(),
      choices: [
        () =>
          HttpResponse.json({
            choices: [
              choice('curry', { urgency: { code: 'eat_today' }, portions: 1 }),
              choice('chili', { place: 'freezer', portions: 6, urgency: { code: 'freezer_until', until: '2027-02-13' }, take_out_on: day(1) }),
            ],
          }),
      ],
      changed: () =>
        HttpResponse.json(changedFrom(after, [{ code: 'take_out_needed', dish_id: DISHES.chili.dish_id, day: TUESDAY, meal: 'dinner', take_out_on: day(1) }]), { status: 201 }),
    })
    const { user, container } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')

    await tap(user, sheet, texts.meal.otherDish)

    const dishes = await within(sheet).findAllByRole('button', { name: /parts?$/ })
    const names = ['curry à manger aujourd’hui, 1 part', 'chili avant le 13 février, à sortir demain soir, 6 parts']
    expect(dishes).toEqual(names.map((name) => within(sheet).getByRole('button', { name })))
    expect(api.choiceReads.map((url) => Object.fromEntries(url.searchParams))).toEqual([{ day: TUESDAY, meal: 'dinner', person_id: SAM }])
    expect(await verifieAxe(container)).toEqual([])
    await user.click(dishes[1]!)

    await closed()
    expect(api.sent).toHaveLength(1)
    expect(estCleIdempotence(api.sent[0]!.key)).toBe(true)
    expect(api.sent[0]!.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      day: TUESDAY,
      meal: 'dinner',
      persons: [
        { person_id: SAM, slot_version: 0, plan: { kind: 'portion', dish_id: DISHES.chili.dish_id } },
        { person_id: LEA, slot_version: 0, plan: { kind: 'portion', dish_id: DISHES.chili.dish_id } },
      ],
    })
    await waitFor(() => expect(bubbleText()).toBe('Chili mardi soir. À sortir demain soir, du coup.'))
    // § 16, table du focus : un choix dans la feuille d'un repas amène à la carte de ce repas ; la bulle, annoncée, le dit.
    expect(screen.getByRole('button', { name: 'mardi 17, soir\u202f: chili, pour Sam et Léa, à sortir demain soir' })).toHaveFocus()
  })

  it('pour un seul convive, la part montrée est celle qui se pose ; trop proche pour être sortie, elle se dit « encore congelée »', async () => {
    const frozen = choice('chili', { place: 'freezer', still_frozen: true, urgency: { code: 'freezer_until', until: '2027-02-13' } })
    const api = mealApi({ before: tuesdayDinner({ people: [LEA], state: 'planned', plan: gratin }), choices: [() => HttpResponse.json({ choices: [frozen] })] })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: gratin, pour Léa')
    await tap(user, sheet, texts.meal.otherDish)

    await user.click(await within(sheet).findByRole('button', { name: 'chili avant le 13 février, encore congelée, 2 parts' }))

    await closed()
    expect(api.choiceReads[0]?.searchParams.get('person_id')).toBe(LEA)
    expect(guests(api.sent[0])).toEqual([{ person_id: LEA, slot_version: 1, plan: { kind: 'portion', dish_id: DISHES.chili.dish_id, portion_id: frozen.portion_id } }])
  })

  it('aucun plat libre : la feuille le dit ; la liste ne se lit pas : elle le dit, et « Réessayer » la relit', async () => {
    mealApi({
      before: week(),
      choices: [() => HttpResponse.json({ choices: [] }), () => refusal(500, 'erreur_interne'), () => HttpResponse.json({ choices: [choice('curry')] })],
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.otherDish)
    expect(await within(sheet).findByText(texts.meal.noDish)).toBeVisible()
    await tap(user, sheet, texts.meal.back)

    await tap(user, sheet, texts.meal.otherDish)

    expect(await within(sheet).findByText(texts.meal.dishesUnread)).toBeVisible()
    await tap(user, sheet, texts.write.retry)
    expect(await within(sheet).findByRole('button', { name: /^curry/ })).toBeVisible()
    // « Réessayer » parti avec la réponse, le focus va à ce qui le remplace.
    expect(within(sheet).getByRole('list')).toHaveFocus()
  })

  it('relue après un échec, la liste vide : le focus va à la phrase qui le dit', async () => {
    mealApi({ before: week(), choices: [() => refusal(500, 'erreur_interne'), () => HttpResponse.json({ choices: [] })] })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.otherDish)
    await within(sheet).findByText(texts.meal.dishesUnread)

    await tap(user, sheet, texts.write.retry)

    expect(await within(sheet).findByText(texts.meal.noDish)).toHaveFocus()
  })

  it('la liste se relit à chaque fois : celle d’avant ne s’y montre pas, même le temps de la relire', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    mealApi({
      before: week(),
      choices: [
        () => HttpResponse.json({ choices: [choice('curry')] }),
        async () => {
          await held
          return HttpResponse.json({ choices: [choice('chili')] })
        },
      ],
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.otherDish)
    expect(await within(sheet).findByRole('button', { name: /^curry/ })).toBeVisible()
    await tap(user, sheet, texts.meal.back)

    await tap(user, sheet, texts.meal.otherDish)

    expect(within(sheet).getByText(etats.chargement)).toBeVisible()
    expect(within(sheet).queryByRole('button', { name: /^curry/ })).toBeNull()
    release()
    expect(await within(sheet).findByRole('button', { name: /^chili/ })).toBeVisible()
  })

  it('à deux, la liste dit mes parts, même quand l’autre vient d’abord dans le foyer', async () => {
    const api = mealApi({ before: week({ household: [LEA, SAM] }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')

    await tap(user, sheet, texts.meal.otherDish)

    expect(await within(sheet).findByRole('button', { name: /^curry/ })).toBeVisible()
    expect(api.choiceReads.map((url) => url.searchParams.get('person_id'))).toEqual([SAM])
  })
})

describe('Changer un repas : autre chose, pas là, vider, pour qui (§ 5.2)', () => {
  it('« Autre chose » : « Resto » remplace la part, qui redevient libre', async () => {
    const after = tuesdayDinner({ people: [SAM], state: 'planned', plan: other('Resto') })
    const api = mealApi({
      before: tuesdayDinner({ people: [SAM], state: 'planned', plan: gratin }),
      changed: () => HttpResponse.json(changedFrom(after, [{ code: 'part_released', dish_id: DISHES.gratin.dish_id, person_id: SAM }]), { status: 201 }),
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: gratin, pour Sam')
    await tap(user, sheet, texts.meal.otherThing)

    await tap(user, sheet, 'Resto')

    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: SAM, slot_version: 1, plan: { kind: 'other', label: 'Resto' } }])
    await waitFor(() => expect(bubbleText()).toBe('Ta part de gratin redevient libre.'))
  })

  it('« Autre chose » : un mot, sans ses espaces du bord ; sans un mot, « C’est ça » ne se touche pas', async () => {
    const api = mealApi({ before: week({ household: [SAM] }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.otherThing)
    const word = within(sheet).getByRole('textbox', { name: texts.meal.word })
    await user.type(word, '   ')
    expect(within(sheet).getByRole('button', { name: texts.meal.confirm })).toBeDisabled()

    await user.type(word, 'Pique-nique  ')
    await tap(user, sheet, texts.meal.confirm)

    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: SAM, slot_version: 0, plan: { kind: 'other', label: 'Pique-nique' } }])
  })

  it('« Autre chose » : un mot de plus de 80 caractères se dit trop long avant d’être noté, sans être coupé en silence', async () => {
    const api = mealApi({ before: week({ household: [SAM] }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.otherThing)
    const word = within(sheet).getByRole('textbox', { name: texts.meal.word })
    const tooLong = 'Resto chez les parents de Sam avec le dessert maison et le café en terrasse au soleil, super !!'

    await user.click(word)
    await user.paste(tooLong)

    expect(word).toHaveValue(tooLong)
    expect(word).toHaveAttribute('aria-invalid', 'true')
    expect(within(sheet).getByRole('alert')).toHaveTextContent(texts.meal.wordTooLong)
    expect(within(sheet).getByRole('button', { name: texts.meal.confirm })).toBeDisabled()
    await user.keyboard('{Enter}')
    expect(api.sent).toEqual([])

    // 80 caractères une fois les bords retirés, dont des emojis que `length` compterait double : le mot passe, entier.
    const longest = `${'🍕'.repeat(40)}${'é'.repeat(40)}`
    await user.clear(word)
    await user.paste(`  ${longest}  `)
    expect(word).not.toHaveAttribute('aria-invalid')
    await tap(user, sheet, texts.meal.confirm)

    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: SAM, slot_version: 0, plan: { kind: 'other', label: longest } }])
  })

  it('sur la ligne de Léa, « Léa ne mange pas là » : sa part reste au frigo, et Popote le dit', async () => {
    const after = week({ meals: { 2: { dinner: [{ people: [SAM], state: 'planned', plan: curry }, { people: [LEA], state: 'away' }] } } })
    const api = mealApi({
      before: week({ meals: { 2: { dinner: [{ people: [SAM], state: 'planned', plan: curry }, { people: [LEA], state: 'planned', plan: gratin }] } } }),
      changed: () => HttpResponse.json(changedFrom(after, [{ code: 'part_stays_in_fridge', dish_id: DISHES.gratin.dish_id, person_id: LEA }]), { status: 201 }),
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: gratin, pour Léa')
    expect(within(sheet).queryByRole('button', { name: texts.meal.away })).toBeNull()

    await tap(user, sheet, 'Léa ne mange pas là')

    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: LEA, slot_version: 1, plan: { kind: 'away' } }])
    await waitFor(() => expect(bubbleText()).toBe('Léa ne mange pas là mardi ? Sa part de gratin reste au frigo.'))
    expect(screen.getByRole('button', { name: 'mardi 17, soir\u202f: pas là, pour Léa' })).toBeVisible()
  })

  it('« Je ne mange pas là » sur un repas vide à deux : je suis seul « pas là », le repas de Léa ne bouge pas', async () => {
    const api = mealApi({
      before: tuesdayDinner(),
      after: tuesdayDinner({ people: [SAM], state: 'away' }),
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')

    await tap(user, sheet, texts.meal.away)

    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: SAM, slot_version: 0, plan: { kind: 'away' } }])
    // Le focus va à la ligne de ceux que le choix touche.
    await waitFor(() => expect(screen.getByRole('button', { name: 'mardi 17, soir\u202f: pas là, pour Sam' })).toHaveFocus())
    expect(screen.getByRole('button', { name: 'mardi 17, soir\u202f: rien de prévu, pour Léa' })).toBeVisible()
  })

  it('« Je ne mange pas là » sur un plat pris à deux, une part du congélateur : ma part y reste, Léa garde la sienne', async () => {
    const api = mealApi({
      before: tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: chili }),
      changed: () =>
        HttpResponse.json(
          changedFrom(tuesdayDinner({ people: [LEA], state: 'planned', plan: chili }, { people: [SAM], state: 'away' }), [
            { code: 'part_stays_in_freezer', dish_id: DISHES.chili.dish_id, person_id: SAM },
          ]),
          { status: 201 },
        ),
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: chili, pour Sam et Léa')

    await tap(user, sheet, texts.meal.away)

    expect(guests(api.sent[0])).toEqual([{ person_id: SAM, slot_version: 1, plan: { kind: 'away' } }])
    await waitFor(() => expect(bubbleText()).toBe('Tu ne manges pas là mardi ? Ta part de chili reste au congélateur.'))
  })

  it('« Autre chose » à deux, des parts du congélateur : « Vous ne mangez pas là… », vos parts y restent', async () => {
    mealApi({
      before: tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: chili }),
      changed: () =>
        HttpResponse.json(
          changedFrom(tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: other('Resto') }), [
            { code: 'part_stays_in_freezer', dish_id: DISHES.chili.dish_id, person_id: SAM },
            { code: 'part_stays_in_freezer', dish_id: DISHES.chili.dish_id, person_id: LEA },
          ]),
          { status: 201 },
        ),
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: chili, pour Sam et Léa')
    await tap(user, sheet, texts.meal.otherThing)

    await tap(user, sheet, 'Resto')

    await waitFor(() => expect(bubbleText()).toBe('Vous ne mangez pas là mardi ? Vos parts de chili restent au congélateur.'))
  })

  it('« Moi seulement » : un repas pris à deux ne change que pour moi', async () => {
    const api = mealApi({ before: tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: gratin }) })
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: texts.onlyMe }))
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: gratin')

    await tap(user, sheet, texts.meal.away)

    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: SAM, slot_version: 1, plan: { kind: 'away' } }])
  })

  it('« Vider » : le repas redevient « rien de prévu »', async () => {
    const api = mealApi({ before: tuesdayDinner({ people: [SAM, LEA], state: 'away' }), after: week() })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: pas là')

    await tap(user, sheet, texts.meal.clear)

    await closed()
    expect(guests(api.sent[0])).toEqual([
      { person_id: SAM, slot_version: 1, plan: { kind: 'empty' } },
      { person_id: LEA, slot_version: 1, plan: { kind: 'empty' } },
    ])
    expect(await screen.findByRole('button', { name: 'mardi 17, soir\u202f: rien de prévu' })).toBeVisible()
  })

  it('« Pour qui ? » : retirer Léa vide sa case ; la mienne part telle quelle, à sa version lue, pour qu’un changement d’ailleurs refuse tout', async () => {
    const api = mealApi({ before: tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: curry }), after: tuesdayDinner({ people: [SAM], state: 'planned', plan: curry }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: curry, pour Sam et Léa')
    expect(within(forWhom(sheet)).getByRole('button', { name: texts.meal.both })).toHaveAttribute('aria-pressed', 'true')
    expect(within(forWhom(sheet)).getByRole('button', { name: 'Sam' })).toHaveAttribute('aria-pressed', 'false')

    await user.click(within(forWhom(sheet)).getByRole('button', { name: 'Sam' }))

    await closed()
    expect(guests(api.sent[0])).toEqual([
      { person_id: SAM, slot_version: 1, plan: { kind: 'portion', dish_id: DISHES.curry.dish_id } },
      { person_id: LEA, slot_version: 1, plan: { kind: 'empty' } },
    ])
    expect(await screen.findByRole('button', { name: 'mardi 17, soir\u202f: curry, pour Sam' })).toBeVisible()
  })

  it('« Pour qui ? » : ajouter Léa lui pose le même plat, le serveur choisit sa part', async () => {
    const api = mealApi({ before: tuesdayDinner({ people: [SAM], state: 'planned', plan: curry }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: curry, pour Sam')

    await user.click(within(forWhom(sheet)).getByRole('button', { name: texts.meal.both }))

    await closed()
    expect(guests(api.sent[0])).toEqual([
      { person_id: SAM, slot_version: 1, plan: { kind: 'portion', dish_id: DISHES.curry.dish_id } },
      { person_id: LEA, slot_version: 0, plan: { kind: 'portion', dish_id: DISHES.curry.dish_id } },
    ])
  })

  it('un repas vide pour les deux : « Pour qui ? » dit pour qui part le choix, « Vous deux » d’abord, et ne change rien tout seul', async () => {
    const api = mealApi({ before: week(), after: tuesdayDinner({ people: [LEA], state: 'planned', plan: other('Resto') }) })
    const { user, container } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    expect(within(forWhom(sheet)).getByRole('button', { name: texts.meal.both })).toHaveAttribute('aria-pressed', 'true')
    expect(await verifieAxe(container)).toEqual([])

    await user.click(within(forWhom(sheet)).getByRole('button', { name: 'Léa' }))

    expect(within(forWhom(sheet)).getByRole('button', { name: 'Léa' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(forWhom(sheet)).getByRole('button', { name: texts.meal.both })).toHaveAttribute('aria-pressed', 'false')
    expect(api.sent).toEqual([])
    await tap(user, sheet, texts.meal.otherThing)
    await tap(user, sheet, 'Resto')

    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: LEA, slot_version: 0, plan: { kind: 'other', label: 'Resto' } }])
    await waitFor(() => expect(screen.getByRole('button', { name: 'mardi 17, soir\u202f: Resto, pour Léa' })).toHaveFocus())
  })

  it('un repas vide pour les deux, « Pour qui ? » sur Léa : « Un autre plat » montre ses parts et pose celle qu’on touche', async () => {
    const api = mealApi({ before: week() })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await user.click(within(forWhom(sheet)).getByRole('button', { name: 'Léa' }))
    await tap(user, sheet, texts.meal.otherDish)

    await user.click(await within(sheet).findByRole('button', { name: /^curry/ }))

    await closed()
    expect(api.choiceReads[0]?.searchParams.get('person_id')).toBe(LEA)
    expect(guests(api.sent[0])).toEqual([{ person_id: LEA, slot_version: 0, plan: { kind: 'portion', dish_id: DISHES.curry.dish_id, portion_id: choice('curry').portion_id } }])
  })

  it('un repas vide pour les deux, « Pour qui ? » sur Léa : « Léa ne mange pas là » ne touche qu’à sa case ; revenu à « Vous deux », c’est « Je ne mange pas là »', async () => {
    const api = mealApi({ before: tuesdayDinner(), after: tuesdayDinner({ people: [LEA], state: 'away' }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await user.click(within(forWhom(sheet)).getByRole('button', { name: 'Léa' }))
    expect(within(sheet).queryByRole('button', { name: texts.meal.away })).toBeNull()
    await user.click(within(forWhom(sheet)).getByRole('button', { name: texts.meal.both }))
    expect(within(sheet).getByRole('button', { name: texts.meal.away })).toBeVisible()
    await user.click(within(forWhom(sheet)).getByRole('button', { name: 'Léa' }))

    await tap(user, sheet, 'Léa ne mange pas là')

    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: LEA, slot_version: 0, plan: { kind: 'away' } }])
    await waitFor(() => expect(screen.getByRole('button', { name: 'mardi 17, soir\u202f: pas là, pour Léa' })).toHaveFocus())
  })

  it('« Pour qui ? » sur « Resto » : passer à Léa vide la case de Sam et pose le même mot à Léa', async () => {
    const api = mealApi({ before: tuesdayDinner({ people: [SAM], state: 'planned', plan: other('Resto') }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: Resto, pour Sam')

    await user.click(within(forWhom(sheet)).getByRole('button', { name: 'Léa' }))

    await closed()
    expect(guests(api.sent[0])).toEqual([
      { person_id: SAM, slot_version: 1, plan: { kind: 'empty' } },
      { person_id: LEA, slot_version: 0, plan: { kind: 'other', label: 'Resto' } },
    ])
  })
})

describe('Changer un repas : les refus et l’écriture (§ 5.2, § 16)', () => {
  const changedByLea = changedFrom(tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: chili })).week_patch
  const CHANGED_ROW = 'mardi 17, soir\u202f: chili, pour Sam et Léa'
  const EMPTY_ROW = 'mardi 17, soir\u202f: rien de prévu'

  it.each([
    // Un 409 porte la semaine relue (Léa y a posé le chili) ; un 422 n'en porte pas, la semaine reste celle qu'on a lue.
    ['semaine_changee', 409, { week_patch: changedByLea }, 'Léa vient de changer ce repas. Regarde, et réessaie.', CHANGED_ROW],
    ['repas_note', 409, { week_patch: changedByLea, person_ids: [LEA] }, 'Pas possible pour Léa.', CHANGED_ROW],
    ['repas_note', 409, { week_patch: changedByLea, person_ids: [SAM, LEA] }, 'Pas possible pour toi et Léa.', CHANGED_ROW],
    ['plus_de_part', 409, { week_patch: changedByLea, person_ids: [LEA], dish_id: DISHES.curry.dish_id }, 'Il n’y a plus de curry pour Léa.', CHANGED_ROW],
    ['trop_tard', 422, { dish_id: DISHES.curry.dish_id, due_on: day(1) }, 'Trop tard pour les parts de curry : elles sont à manger avant demain.', EMPTY_ROW],
    ['cible_impossible', 422, {}, 'Pas possible pour ce repas.', EMPTY_ROW],
  ])('%s (%i) : la feuille se ferme, la semaine se montre à jour, et la bulle le dit', async (code, status, extra, phrase, row) => {
    mealApi({ before: week(), changed: () => refusal(status, code, extra) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.otherDish)

    await user.click(await within(sheet).findByRole('button', { name: /^curry/ }))

    await closed()
    await waitFor(() => expect(bubbleText()).toBe(phrase))
    expect(screen.getByRole('button', { name: row })).toHaveFocus()
  })

  it('« Pour qui ? » Léa, alors que Léa vient de changer sa case ailleurs : sa version lue part avec elle, le serveur refuse, rien n’est écrit', async () => {
    const changedElsewhere = week({ meals: { 2: { dinner: [{ people: [SAM], state: 'planned', plan: curry }, { people: [LEA], state: 'planned', plan: other('Resto') }] } } })
    const api = mealApi({ before: tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: curry }), changed: () => refusal(409, 'semaine_changee', { week_patch: changedFrom(changedElsewhere).week_patch }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: curry, pour Sam et Léa')

    await user.click(within(forWhom(sheet)).getByRole('button', { name: 'Léa' }))

    await closed()
    expect(guests(api.sent[0])).toContainEqual({ person_id: LEA, slot_version: 1, plan: { kind: 'portion', dish_id: DISHES.curry.dish_id } })
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer ce repas. Regarde, et réessaie.'))
  })

  it('« semaine_changee » de ma main (un autre appareil) : « Ce repas vient de changer. »', async () => {
    const changedByMe = tuesdayDinner({ people: [SAM], state: 'planned', plan: chili })
    mealApi({ before: week({ household: [SAM] }), changed: () => refusal(409, 'semaine_changee', { week_patch: changedFrom(changedByMe).week_patch }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')

    await tap(user, sheet, texts.meal.away)

    await waitFor(() => expect(bubbleText()).toBe('Ce repas vient de changer. Regarde, et réessaie.'))
  })

  it('« repas_passe » : la bulle le dit, et la semaine se relit', async () => {
    let weekReads = 0
    mealApi({ before: week({ household: [SAM] }), changed: () => refusal(422, 'repas_passe') })
    serveur.use(
      http.get(`${API}/me/week`, () => {
        weekReads += 1
        return HttpResponse.json(week({ household: [SAM] }))
      }),
    )
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')

    await tap(user, sheet, texts.meal.away)

    await waitFor(() => expect(bubbleText()).toBe('Ce repas est passé.'))
    await waitFor(() => expect(weekReads).toBe(2))
  })

  it('un 409 qui n’est pas un problème lisible n’est pas un refus connu : « Pas noté. », la feuille reste ouverte', async () => {
    mealApi({ before: week({ household: [SAM] }), changed: () => HttpResponse.json({ code: 'semaine_changee' }, { status: 409 }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')

    await tap(user, sheet, texts.meal.away)

    expect(await within(sheet).findByText(texts.write.refused)).toBeVisible()
    expect(screen.getByRole('dialog', { name: 'Mardi soir' })).toBe(sheet)
  })

  it('l’issue inconnue : « Pas sûr que ce soit noté. » ; « Réessayer » renvoie le même changement sous la même clé', async () => {
    let answers = 0
    const api = mealApi({
      before: week({ household: [SAM] }),
      changed: () => (++answers === 1 ? refusal(409, 'requete_en_cours') : HttpResponse.json(changedFrom(week({ household: [SAM] })), { status: 201 })),
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.away)

    expect(await within(sheet).findByText(texts.write.uncertain)).toBeVisible()
    await tap(user, sheet, texts.write.retry)

    await closed()
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]).toEqual(api.sent[0])
  })

  it('refusé sans raison connue : « Pas noté. », la feuille reste ouverte, et un autre choix part sous un autre identifiant', async () => {
    let answers = 0
    const api = mealApi({
      before: week({ household: [SAM] }),
      changed: () => (++answers === 1 ? refusal(400, 'requete_invalide') : HttpResponse.json(changedFrom(week({ household: [SAM] })), { status: 201 })),
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.away)
    expect(await within(sheet).findByText(texts.write.refused)).toBeVisible()
    expect(screen.getByRole('dialog', { name: 'Mardi soir' })).toBe(sheet)

    await tap(user, sheet, texts.meal.away)

    await closed()
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]!.key).not.toBe(api.sent[0]!.key)
    expect(api.sent[1]!.body.id).not.toBe(api.sent[0]!.body.id)
  })

  it('hors ligne : « En attente. », puis le changement part au retour du réseau', async () => {
    const api = mealApi({ before: week({ household: [SAM] }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    onlineManager.setOnline(false)

    await tap(user, sheet, texts.meal.away)

    expect(await within(sheet).findByText(texts.write.pending)).toBeVisible()
    expect(api.sent).toEqual([])
    onlineManager.setOnline(true)
    await closed()
    expect(api.sent).toHaveLength(1)
  })

  it('hors ligne, « Vider » : seul le bouton touché tourne, les autres attendent sans rond ; au retour du réseau, le focus va au repas', async () => {
    mealApi({ before: tuesdayDinner({ people: [SAM, LEA], state: 'planned', plan: gratin }), after: week() })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: gratin, pour Sam et Léa')
    onlineManager.setOnline(false)

    await tap(user, sheet, texts.meal.clear)

    expect(await within(sheet).findByText(texts.write.pending)).toBeVisible()
    expect(within(sheet).getByRole('button', { name: texts.meal.clear })).toHaveAttribute('aria-busy', 'true')
    for (const name of [texts.meal.away, texts.meal.move, texts.meal.both, 'Sam', 'Léa']) {
      const held = within(sheet).getByRole('button', { name })
      expect(held).not.toHaveAttribute('aria-busy')
      expect(held).toHaveAttribute('aria-disabled', 'true')
    }
    onlineManager.setOnline(true)
    await closed()
    await waitFor(() => expect(screen.getByRole('button', { name: 'mardi 17, soir\u202f: rien de prévu' })).toHaveFocus())
  })

  it('hors ligne, un choix en attente : « Un autre plat », « Autre chose » et « Manger en plus » attendent aussi, rien d’autre ne s’ouvre', async () => {
    const api = mealApi({ before: week({ household: [SAM] }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'dimanche 15, soir\u202f: rien de prévu', 'Ce soir')
    onlineManager.setOnline(false)

    await tap(user, sheet, texts.meal.away)

    expect(await within(sheet).findByText(texts.write.pending)).toBeVisible()
    for (const name of [texts.meal.otherDish, texts.meal.otherThing, texts.eatMore.open]) {
      const held = within(sheet).getByRole('button', { name })
      expect(held).not.toHaveAttribute('aria-busy')
      expect(held).toHaveAttribute('aria-disabled', 'true')
      await user.click(held)
      expect(within(sheet).getByRole('button', { name: texts.meal.away })).toHaveAttribute('aria-busy', 'true')
    }
    onlineManager.setOnline(true)
    await closed()
    expect(api.sent).toHaveLength(1)
  })

  it('« Autre chose » hors ligne : seule la suggestion touchée tourne', async () => {
    const api = mealApi({ before: week({ household: [SAM] }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.otherThing)
    onlineManager.setOnline(false)

    await tap(user, sheet, 'Resto')

    expect(await within(sheet).findByText(texts.write.pending)).toBeVisible()
    expect(within(sheet).getByRole('button', { name: 'Resto' })).toHaveAttribute('aria-busy', 'true')
    expect(within(sheet).getByRole('button', { name: 'Sandwich' })).not.toHaveAttribute('aria-busy')
    expect(within(sheet).getByRole('button', { name: 'Sandwich' })).toHaveAttribute('aria-disabled', 'true')
    onlineManager.setOnline(true)
    await closed()
    expect(api.sent).toHaveLength(1)
  })

  it('sans réponse : trois envois sous la même clé, puis « Pas sûr que ce soit noté. »', async () => {
    const api = mealApi({ before: week({ household: [SAM] }), changed: () => HttpResponse.error() })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')

    await tap(user, sheet, texts.meal.away)

    expect(await within(sheet).findByText(texts.write.uncertain, {}, { timeout: 8000 })).toBeVisible()
    expect(api.sent).toHaveLength(3)
    expect(new Set(api.sent.map((sent) => sent.key)).size).toBe(1)
    expect(new Set(api.sent.map((sent) => sent.body.id)).size).toBe(1)
  }, 15_000)

  it('en ligne, une reprise en pause (l’app au second plan) ne se dit pas « En attente. »', async () => {
    let answers = 0
    const api = mealApi({
      before: week({ household: [SAM] }),
      changed: () => (++answers === 1 ? HttpResponse.json({}, { status: 503 }) : HttpResponse.json(changedFrom(week({ household: [SAM] })), { status: 201 })),
    })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    focusManager.setFocused(false)

    await tap(user, sheet, texts.meal.away)

    // La reprise part une seconde après le 503 : au second plan, TanStack Query la met en pause.
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(api.sent).toHaveLength(1)
    expect(within(sheet).queryByText(texts.write.pending)).toBeNull()
    focusManager.setFocused(true)
    await closed()
    expect(api.sent).toHaveLength(2)
  }, 10_000)

  it('un changement en attente : toucher un autre repas rouvre sa feuille, qui dit où il en est', async () => {
    const api = mealApi({ before: week({ household: [SAM] }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    onlineManager.setOnline(false)
    await tap(user, sheet, texts.meal.away)
    expect(await within(sheet).findByText(texts.write.pending)).toBeVisible()
    fireEvent(sheet, new Event('cancel', { cancelable: true }))
    await closed()

    const again = await openMeal(user, 'mercredi 18, soir\u202f: rien de prévu')

    expect(within(again).getByText(texts.write.pending)).toBeVisible()
    onlineManager.setOnline(true)
    await closed()
    expect(guests(api.sent[0])).toEqual([{ person_id: SAM, slot_version: 0, plan: { kind: 'away' } }])
    expect(api.sent[0]!.body.day).toBe(TUESDAY)
    expect(api.sent).toHaveLength(1)
  })

  it('une relecture de la semaine partie avant la réponse ne remet pas l’ancienne par-dessus', async () => {
    const before = tuesdayDinner({ people: [SAM], state: 'planned', plan: gratin })
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let served = () => {}
    const stale = new Promise<void>((resolve) => (served = resolve))
    mealApi({ before, after: tuesdayDinner({ people: [SAM], state: 'planned', plan: other('Resto') }) })
    let reads = 0
    serveur.use(
      http.get(`${API}/me/week`, async () => {
        if (++reads === 1) return HttpResponse.json(before)
        await held
        served()
        return HttpResponse.json(before)
      }),
    )
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: gratin, pour Sam')
    await tap(user, sheet, texts.meal.otherThing)
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    await waitFor(() => expect(reads).toBe(2))

    await tap(user, sheet, 'Resto')
    await closed()
    release()
    await stale
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(screen.getByRole('button', { name: 'mardi 17, soir\u202f: Resto, pour Sam' })).toBeVisible()
  })

  it('un double appui n’envoie qu’un changement', async () => {
    const api = mealApi({ before: week({ household: [SAM] }) })
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    const away = within(sheet).getByRole('button', { name: texts.meal.away })

    fireEvent.click(away)
    fireEvent.click(away)

    await closed()
    expect(api.sent).toHaveLength(1)
  })
})

describe('Changer un repas : la bulle pendant le placement (§ 5.1, § 5.2)', () => {
  it('ce que Popote dit d’un changement est suivi de la question dont les réponses restent dessous, et s’efface dès que le placement avance ; l’aperçu ne s’ouvre pas', async () => {
    const fresh = { bubble: { kind: 'fresh_portions', count: 10 }, fresh: { count: 10, cursor: 'curseur-1' } } as const
    mealApi({
      before: week({ ...fresh, meals: { 2: { dinner: [{ people: [SAM], state: 'planned', plan: gratin }] } } }),
      changed: () =>
        HttpResponse.json(
          changedFrom(week({ ...fresh, meals: { 2: { dinner: [{ people: [SAM], state: 'planned', plan: other('Resto') }] } } }), [
            { code: 'part_released', dish_id: DISHES.gratin.dish_id, person_id: SAM },
          ]),
          { status: 201 },
        ),
    })
    serveur.use(http.get(`${API}/me/placement-proposal`, () => HttpResponse.json(proposal())))
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: gratin, pour Sam')
    await tap(user, sheet, texts.meal.otherThing)
    await tap(user, sheet, 'Resto')
    await waitFor(() => expect(bubbleText()).toBe(`Ta part de gratin redevient libre. ${said(texts.bubble.freshPortions(10, false))}`))

    await user.click(screen.getByRole('button', { name: texts.placement.placeThem(10) }))

    await waitFor(() => expect(bubbleText()).toBe('Vos dîners jusqu’à jeudi. Le frigo d’abord, le congélateur ensuite. Ça te va ?'))
    // L'aperçu n'est pas écrit : changer un repas par-dessus écrirait sur des cases que « Ça me va » s'apprête à remplir.
    expect(screen.getByText('mardi 17, soir : Resto, pour Sam')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^mardi 17, soir/ })).toBeNull()
  })
})

describe('Changer un repas : la bulle au passage de minuit (§ 5.2)', () => {
  it('ce que Popote a dit d’un changement se retire quand le jour change : son « demain » ne dirait plus le même jour', async () => {
    const chiliDinner = { people: [SAM, LEA], state: 'planned', plan: chili, label: { code: 'to_take_out', day: day(1) } } as const
    const nextDay = week({ today: day(1), meals: { 1: { dinner: [chiliDinner] } } })
    mealApi({
      before: week(),
      choices: [() => HttpResponse.json({ choices: [choice('chili', { place: 'freezer', take_out_on: day(1) })] })],
      changed: () =>
        HttpResponse.json(changedFrom(tuesdayDinner(chiliDinner), [{ code: 'take_out_needed', dish_id: DISHES.chili.dish_id, day: TUESDAY, meal: 'dinner', take_out_on: day(1) }]), {
          status: 201,
        }),
    })
    let midnight = false
    serveur.use(http.get(`${API}/me/week`, () => (midnight ? HttpResponse.json(nextDay) : undefined)))
    const { user } = await opens()
    const sheet = await openMeal(user, 'mardi 17, soir\u202f: rien de prévu')
    await tap(user, sheet, texts.meal.otherDish)
    await user.click(await within(sheet).findByRole('button', { name: /^chili/ }))
    await waitFor(() => expect(bubbleText()).toBe('Chili mardi soir. À sortir demain soir, du coup.'))

    midnight = true
    focusManager.setFocused(false)
    focusManager.setFocused(true)

    await waitFor(() => expect(bubbleText()).toBe(said(bubblePhrase(nextDay))))
  })
})
