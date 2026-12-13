import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MealMoved } from '../../api/ressources/meals'
import type { Week } from '../../api/ressources/week'
import { estCleIdempotence } from '../../api/idempotence'
import { week as texts } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { refusal, weekPatchOf } from '../../test/meals'
import { DISHES, proposal } from '../../test/placement'
import { API, bubbleText, ME, mountWeek } from '../../test/week-screen'
import { day, LEA, portion, SAM, week } from '../../test/week'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
})
afterAll(() => serveur.close())

const TUESDAY = day(2)
const WEDNESDAY = day(3)
const curry = portion('curry', { dish_id: DISHES.curry.dish_id })
const gratin = portion('gratin', { dish_id: DISHES.gratin.dish_id })
const chili = portion('chili', { dish_id: DISHES.chili.dish_id })

const CURRY_ROW = 'mercredi 18, soir : curry, pour Sam et Léa'
/** Le curry de nous deux mercredi soir, et ce que le test pose en plus. */
const withCurry = (extra: Parameters<typeof week>[0] = {}) => week({ ...extra, meals: { 3: { dinner: [{ people: [SAM, LEA], state: 'planned', plan: curry }] }, ...extra.meals } })
const curryOnTuesday = week({ meals: { 2: { lunch: [{ people: [SAM, LEA], state: 'planned', plan: curry }] } } })

/** Ce que le serveur rend après un déplacement : la semaine relue, telle que `after`. */
const movedFrom = (after: Week, consequences: MealMoved['consequences'] = []): MealMoved => ({
  outcome: 'done',
  meals: [
    { day: WEDNESDAY, meal: 'dinner' },
    { day: TUESDAY, meal: 'lunch' },
  ],
  consequences,
  week_patch: weekPatchOf(after),
})

type Sent = { key: string | null; body: Record<string, unknown> }

/** La semaine côté serveur : `before` à la lecture, et `moved` qui répond à chaque déplacement (sans réponse de lui : fait, la semaine devenue `after`). */
function moveApi(options: { before: Week; after?: Week; moved?: () => Response | Promise<Response> | undefined }) {
  const { before, after = curryOnTuesday } = options
  const sent: Sent[] = []
  serveur.use(
    http.get(`${API}/me/week`, () => HttpResponse.json(before)),
    http.post(`${API}/meal-moves`, async ({ request }) => {
      sent.push({ key: request.headers.get('Idempotency-Key'), body: (await request.json()) as Record<string, unknown> })
      return (await options.moved?.()) ?? HttpResponse.json(movedFrom(after), { status: 201 })
    }),
  )
  return { sent }
}

type User = ReturnType<typeof userEvent.setup>

async function opens() {
  const user = userEvent.setup()
  const rendu = mountWeek()
  await screen.findByRole('region', { name: 'mar. 17' })
  return { user, ...rendu }
}

const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

/** Ouvre la feuille de la ligne `row` et touche « Déplacer ». */
async function startsMoving(user: User, row = CURRY_ROW) {
  await user.click(screen.getByRole('button', { name: row }))
  const sheet = await screen.findByRole('dialog')
  await user.click(within(sheet).getByRole('button', { name: texts.meal.move }))
  await closed()
}

const target = (weekday: string, meal: 'lunch' | 'dinner') => screen.getByRole('button', { name: texts.meal.moveHere(weekday, meal) })
const targets = () => screen.queryAllByRole('button', { name: /^Mettre ici/ })
const TUESDAY_LUNCH = ['mardi 17', 'lunch'] as const

describe('Déplacer un repas : choisir où (§ 5.2, § 16)', () => {
  it('« Déplacer » : la feuille se ferme, Popote demande où, et chaque repas à venir devient une cible, sauf celui de la carte', async () => {
    moveApi({ before: withCurry() })
    const { user, container } = await opens()

    await startsMoving(user)

    await waitFor(() => expect(bubbleText()).toBe('Curry va où ? Touche le repas visé.'))
    expect(document.activeElement?.closest('.bulle')).not.toBeNull()
    // Ce soir et les six jours à venir, midi et soir, moins mercredi soir : le midi d'aujourd'hui est passé.
    expect(targets()).toHaveLength(12)
    expect(screen.queryByRole('button', { name: texts.meal.moveHere('dimanche 15', 'lunch') })).toBeNull()
    expect(screen.queryByRole('button', { name: texts.meal.moveHere('mercredi 18', 'dinner') })).toBeNull()
    expect(target('dimanche 15', 'dinner')).toBeVisible()
    // Pendant qu'on choisit, une ligne ne rouvre pas sa feuille.
    expect(screen.queryByRole('button', { name: CURRY_ROW })).toBeNull()
    expect(screen.getByText(CURRY_ROW)).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('« Déplacer » n’est offert qu’à un repas qui a une carte', async () => {
    moveApi({ before: week({ meals: { 2: { dinner: [{ people: [SAM, LEA], state: 'away' }] } } }) })
    const { user } = await opens()

    for (const row of ['mardi 17, soir : pas là', 'mercredi 18, soir : rien de prévu']) {
      await user.click(screen.getByRole('button', { name: row }))
      const sheet = await screen.findByRole('dialog')
      expect(within(sheet).getByRole('button', { name: texts.meal.away })).toBeVisible()
      expect(within(sheet).queryByRole('button', { name: texts.meal.move })).toBeNull()
      fireEvent(sheet, new Event('cancel', { cancelable: true }))
      await closed()
    }
  })

  it('« Annuler » puis Échap : rien n’est écrit, Popote se tait, et le focus revient à la carte', async () => {
    const api = moveApi({ before: withCurry() })
    const { user } = await opens()
    await startsMoving(user)

    await user.click(screen.getByRole('button', { name: texts.meal.moveCancel }))

    expect(targets()).toEqual([])
    expect(document.activeElement).toBe(screen.getByRole('button', { name: CURRY_ROW }))
    expect(bubbleText()).not.toContain('va où')
    await startsMoving(user)
    await user.keyboard('{Escape}')
    expect(targets()).toEqual([])
    expect(document.activeElement).toBe(screen.getByRole('button', { name: CURRY_ROW }))
    expect(api.sent).toEqual([])
  })
  it('Échap dans une feuille ouverte par-dessus (« … ») ferme la feuille seule : on choisit encore', async () => {
    moveApi({ before: withCurry() })
    const { user } = await opens()
    await startsMoving(user)
    await user.click(screen.getByRole('button', { name: texts.more }))
    await screen.findByRole('dialog', { name: texts.more })

    // Le navigateur ferme la feuille sur Échap (jsdom ne le fait pas) : le déplacement, lui, ne doit pas l'entendre.
    await user.keyboard('{Escape}')

    expect(targets()).toHaveLength(12)
    expect(bubbleText()).toBe('Curry va où ? Touche le repas visé.')
  })

  it('tant qu’un changement de la feuille part, « Déplacer » attend ; refusé, son « Pas noté. » ne suit pas la carte', async () => {
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    moveApi({ before: withCurry() })
    serveur.use(
      http.post(`${API}/meal-changes`, async () => {
        await held
        return refusal(400, 'requete_invalide')
      }),
    )
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: CURRY_ROW }))
    const sheet = await screen.findByRole('dialog')
    await user.click(within(sheet).getByRole('button', { name: texts.meal.away }))

    const move = within(sheet).getByRole('button', { name: texts.meal.move })
    expect(move).toHaveAttribute('aria-disabled', 'true')
    await user.click(move)
    expect(screen.getByRole('dialog')).toBe(sheet)
    expect(targets()).toEqual([])

    release()
    expect(await within(sheet).findByText(texts.write.refused)).toBeVisible()
    await user.click(move)
    await closed()
    expect(targets()).toHaveLength(12)
    expect(screen.queryByText(texts.write.refused)).toBeNull()
  })

  it('relancer le placement depuis « … » met fin au choix : Popote propose, sans cible ni « Annuler »', async () => {
    moveApi({ before: withCurry() })
    serveur.use(http.get(`${API}/me/placement-proposal`, () => HttpResponse.json(proposal())))
    const { user } = await opens()
    await startsMoving(user)

    await user.click(screen.getByRole('button', { name: texts.more }))
    await user.click(within(await screen.findByRole('dialog', { name: texts.more })).getByRole('button', { name: texts.placement.replaceRest }))

    await waitFor(() => expect(bubbleText()).toMatch(/Ça te va \?$/))
    expect(targets()).toEqual([])
    expect(screen.queryByRole('button', { name: texts.meal.moveCancel })).toBeNull()
  })
})

describe('Déplacer un repas : l’écriture (§ 5.2)', () => {
  it('au clavier, « Mettre ici » déplace la carte de nous deux, tout ou rien, aux versions lues ; Popote le dit', async () => {
    const api = moveApi({ before: withCurry() })
    const { user } = await opens()
    await startsMoving(user)

    target(...TUESDAY_LUNCH).focus()
    await user.keyboard('{Enter}')

    await waitFor(() => expect(bubbleText()).toBe('Curry mardi midi.'))
    expect(api.sent).toHaveLength(1)
    expect(estCleIdempotence(api.sent[0]!.key)).toBe(true)
    expect(api.sent[0]!.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      from: {
        day: WEDNESDAY,
        meal: 'dinner',
        persons: [
          { person_id: SAM, slot_version: 1 },
          { person_id: LEA, slot_version: 1 },
        ],
      },
      to: {
        day: TUESDAY,
        meal: 'lunch',
        persons: [
          { person_id: SAM, slot_version: 0 },
          { person_id: LEA, slot_version: 0 },
        ],
      },
    })
    expect(document.activeElement?.closest('.bulle')).not.toBeNull()
    expect(targets()).toEqual([])
    expect(screen.getByRole('button', { name: 'mardi 17, midi : curry, pour Sam et Léa' })).toBeVisible()
  })

  it('sur un repas occupé, les deux s’échangent, et Popote dit les deux', async () => {
    const swapped = week({
      meals: { 2: { lunch: [{ people: [SAM, LEA], state: 'planned', plan: curry }] }, 3: { dinner: [{ people: [SAM, LEA], state: 'planned', plan: gratin }] } },
    })
    const api = moveApi({ before: withCurry({ meals: { 2: { lunch: [{ people: [SAM, LEA], state: 'planned', plan: gratin }] } } }), after: swapped })
    const { user } = await opens()
    await startsMoving(user)

    await user.click(target(...TUESDAY_LUNCH))

    await waitFor(() => expect(bubbleText()).toBe('Curry mardi midi, gratin mercredi soir.'))
    expect((api.sent[0]!.body.to as { persons: unknown }).persons).toEqual([
      { person_id: SAM, slot_version: 1 },
      { person_id: LEA, slot_version: 1 },
    ])
    expect(screen.getByRole('button', { name: 'mercredi 18, soir : gratin, pour Sam et Léa' })).toBeVisible()
  })

  it('une part congelée qui change de jour : Popote dit quand la sortir', async () => {
    moveApi({
      before: withCurry(),
      moved: () =>
        HttpResponse.json(movedFrom(curryOnTuesday, [{ code: 'take_out_needed', dish_id: DISHES.curry.dish_id, day: TUESDAY, meal: 'lunch', take_out_on: day(1) }]), {
          status: 201,
        }),
    })
    const { user } = await opens()
    await startsMoving(user)

    await user.click(target(...TUESDAY_LUNCH))

    await waitFor(() => expect(bubbleText()).toBe('Curry mardi midi. À sortir demain soir, du coup.'))
  })

  it('« Moi seulement » : une carte à deux se déplace quand même pour les deux', async () => {
    const api = moveApi({ before: withCurry() })
    const { user } = await opens()
    await user.click(screen.getByRole('button', { name: texts.onlyMe }))
    await startsMoving(user, 'mercredi 18, soir : curry')

    await user.click(target(...TUESDAY_LUNCH))

    await waitFor(() => expect(api.sent).toHaveLength(1))
    const persons = (end: unknown) => (end as { persons: { person_id: string }[] }).persons.map((guest) => guest.person_id)
    expect(persons(api.sent[0]!.body.from)).toEqual([SAM, LEA])
    expect(persons(api.sent[0]!.body.to)).toEqual([SAM, LEA])
  })

  it('un double appui n’envoie qu’un déplacement', async () => {
    const api = moveApi({ before: withCurry() })
    const { user } = await opens()
    await startsMoving(user)
    const tuesday = target(...TUESDAY_LUNCH)

    fireEvent.click(tuesday)
    fireEvent.click(tuesday)

    await waitFor(() => expect(bubbleText()).toBe('Curry mardi midi.'))
    expect(api.sent).toHaveLength(1)
  })
})

describe('Déplacer un repas : les refus et l’écriture incertaine (§ 5.2)', () => {
  // Sam a posé le curry pour nous deux ; Léa a posé du chili mardi midi pendant qu'on choisissait : le 409 porte la semaine relue.
  const curryBySam = (read: Week): Week => ({
    ...read,
    days: read.days.map((day) => ({
      ...day,
      meals: day.meals.map((meal) => ({
        ...meal,
        slots: meal.slots.map((slot) => (slot.plan?.kind === 'portion' && slot.plan.dish.dish_id === DISHES.curry.dish_id ? { ...slot, set_by: SAM } : slot)),
      })),
    })),
  })
  const changedByLea = weekPatchOf(curryBySam(withCurry({ meals: { 2: { lunch: [{ people: [LEA], state: 'planned', plan: chili }] } } })))

  it.each([
    ['repas_note', 409, { week_patch: changedByLea, person_ids: [LEA] }, 'Pas possible pour Léa.'],
    ['semaine_changee', 409, { week_patch: changedByLea }, 'Léa vient de changer ce repas. Regarde, et réessaie.'],
    ['trop_tard', 422, { dish_id: DISHES.curry.dish_id, due_on: day(1) }, 'Trop tard pour les parts de curry : elles sont à manger avant demain.'],
    ['repas_passe', 422, {}, 'Ce repas est passé.'],
    ['cible_impossible', 422, {}, 'Pas possible pour ce repas.'],
  ])('%s (%i) : rien ne bouge, on ne choisit plus, et la bulle le dit', async (code, status, extra, phrase) => {
    moveApi({ before: withCurry(), moved: () => refusal(status, code, extra) })
    const { user } = await opens()
    await startsMoving(user)

    await user.click(target(...TUESDAY_LUNCH))

    await waitFor(() => expect(bubbleText()).toBe(phrase))
    expect(document.activeElement?.closest('.bulle')).not.toBeNull()
    expect(targets()).toEqual([])
    expect(screen.getByRole('button', { name: CURRY_ROW })).toBeVisible()
  })

  it('l’issue inconnue : « Pas sûr que ce soit noté. » ; « Réessayer » renvoie le même déplacement sous la même clé', async () => {
    let answers = 0
    const api = moveApi({ before: withCurry(), moved: () => (++answers === 1 ? refusal(409, 'requete_en_cours') : undefined) })
    const { user } = await opens()
    await startsMoving(user)
    await user.click(target(...TUESDAY_LUNCH))

    expect(await screen.findByText(texts.write.uncertain)).toBeVisible()
    await user.click(screen.getByRole('button', { name: texts.write.retry }))

    await waitFor(() => expect(bubbleText()).toBe('Curry mardi midi.'))
    expect(api.sent).toHaveLength(2)
    expect(api.sent[1]).toEqual(api.sent[0])
  })

  it('refusé sans raison connue : « Pas noté. », on choisit encore, et une autre cible part sous un autre identifiant', async () => {
    let answers = 0
    const api = moveApi({ before: withCurry(), moved: () => (++answers === 1 ? refusal(400, 'requete_invalide') : undefined) })
    const { user } = await opens()
    await startsMoving(user)
    await user.click(target(...TUESDAY_LUNCH))
    expect(await screen.findByText(texts.write.refused)).toBeVisible()

    await user.click(target('mardi 17', 'dinner'))

    await waitFor(() => expect(api.sent).toHaveLength(2))
    expect(api.sent[1]!.key).not.toBe(api.sent[0]!.key)
    expect(api.sent[1]!.body.id).not.toBe(api.sent[0]!.body.id)
    expect(api.sent[1]!.body.to).toMatchObject({ day: TUESDAY, meal: 'dinner' })
  })

  it('hors ligne : « En attente. », « Annuler » ne fait rien, puis le déplacement part au retour du réseau', async () => {
    const api = moveApi({ before: withCurry() })
    const { user } = await opens()
    await startsMoving(user)
    onlineManager.setOnline(false)

    await user.click(target(...TUESDAY_LUNCH))

    expect(await screen.findByText(texts.write.pending)).toBeVisible()
    // Parti, le déplacement ne s'abandonne pas : la cible reste montrée jusqu'à sa réponse.
    expect(screen.getByRole('button', { name: texts.meal.moveCancel })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('button', { name: texts.meal.moveCancel }))
    await user.keyboard('{Escape}')
    expect(targets()).not.toEqual([])
    expect(api.sent).toEqual([])
    onlineManager.setOnline(true)
    await waitFor(() => expect(bubbleText()).toBe('Curry mardi midi.'))
    expect(api.sent).toHaveLength(1)
  })
})
