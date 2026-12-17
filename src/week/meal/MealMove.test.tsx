import { onlineManager } from '@tanstack/react-query'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MealMoved } from '../../api/ressources/meals'
import type { Week } from '../../api/ressources/week'
import { estCleIdempotence } from '../../api/idempotence'
import { week as texts } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { refusal, weekPatchOf } from '../../test/meals'
import { DISHES, proposal } from '../../test/placement'
import { plain } from '../../test/plain'
import { API, bubbleText, ME, mountWeek } from '../../test/week-screen'
import { day, LEA, portion, SAM, week } from '../../test/week'
import { LONG_PRESS_MS } from './useCardDrag'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})
afterAll(() => serveur.close())

const TUESDAY = day(2)
const WEDNESDAY = day(3)
const curry = portion('curry', { dish_id: DISHES.curry.dish_id })
const gratin = portion('gratin', { dish_id: DISHES.gratin.dish_id })
const chili = portion('chili', { dish_id: DISHES.chili.dish_id })

const CURRY_ROW = 'mercredi 18, soir\u202f: curry, pour Sam et Léa'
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
    expect(screen.getByText(plain(CURRY_ROW))).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('« Déplacer » n’est offert qu’à un repas qui a une carte', async () => {
    moveApi({ before: week({ meals: { 2: { dinner: [{ people: [SAM, LEA], state: 'away' }] } } }) })
    const { user } = await opens()

    for (const row of ['mardi 17, soir\u202f: pas là', 'mercredi 18, soir\u202f: rien de prévu']) {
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
  it('le retour arrière du téléphone annule le choix et laisse sur la semaine ; « … » ouvert par-dessus, il ne ferme que lui', async () => {
    const api = moveApi({ before: withCurry() })
    const { user, router } = await opens()
    await startsMoving(user)
    await user.click(screen.getByRole('button', { name: texts.more }))
    await screen.findByRole('dialog', { name: texts.more })

    act(() => router.history.back())
    await closed()
    expect(targets()).toHaveLength(12)

    act(() => router.history.back())
    await waitFor(() => expect(targets()).toEqual([]))
    expect(router.state.location.pathname).toBe('/semaine')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: CURRY_ROW }))
    expect(bubbleText()).not.toContain('va où')
    expect(api.sent).toEqual([])
  })

  it('« Annuler » ne laisse pas de retour à faire : le suivant quitte la semaine', async () => {
    moveApi({ before: withCurry() })
    const { user, router } = await opens()
    await startsMoving(user)
    await waitFor(() => expect(router.history.canGoBack()).toBe(true))

    await user.click(screen.getByRole('button', { name: texts.meal.moveCancel }))

    await waitFor(() => expect(router.history.canGoBack()).toBe(false))
    expect(router.state.location.pathname).toBe('/semaine')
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

  it('relancer le placement depuis « … » met fin au choix : Popote propose, sans cible ni « Annuler », ni retour à faire', async () => {
    moveApi({ before: withCurry() })
    serveur.use(http.get(`${API}/me/placement-proposal`, () => HttpResponse.json(proposal())))
    const { user, router } = await opens()
    await startsMoving(user)

    await user.click(screen.getByRole('button', { name: texts.more }))
    await user.click(within(await screen.findByRole('dialog', { name: texts.more })).getByRole('button', { name: texts.placement.replaceRest }))

    await waitFor(() => expect(bubbleText()).toMatch(/Ça te va \?$/))
    expect(targets()).toEqual([])
    expect(screen.queryByRole('button', { name: texts.meal.moveCancel })).toBeNull()
    await waitFor(() => expect(router.history.canGoBack()).toBe(false))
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
    expect(screen.getByRole('button', { name: 'mardi 17, midi\u202f: curry, pour Sam et Léa' })).toBeVisible()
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
    expect(screen.getByRole('button', { name: 'mercredi 18, soir\u202f: gratin, pour Sam et Léa' })).toBeVisible()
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
    await startsMoving(user, 'mercredi 18, soir\u202f: curry')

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

describe('Glisser une carte (§ 5.2)', () => {
  const MOUSE = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }
  const FINGER = { pointerId: 2, pointerType: 'touch', isPrimary: true, button: 0 }
  type Pointer = typeof MOUSE

  const row = (name = CURRY_ROW) => screen.getByRole('button', { name })
  const carried = () => document.querySelector('[data-carried]')
  /** Ce que le navigateur trouve sous le pointeur : happy-dom ne met rien en page, le test le dit. */
  const under = (element: Element | null) => vi.spyOn(document, 'elementFromPoint').mockReturnValue(element)
  const press = (element: Element, pointer: Pointer = MOUSE) => fireEvent.pointerDown(element, { ...pointer, clientX: 100, clientY: 100 })
  /** Le pointeur va à `distance` pixels de là où il s'est posé, au-dessus de `over`. */
  const drag = (over: Element | null, pointer: Pointer = MOUSE, distance = 40) => {
    under(over)
    fireEvent.pointerMove(over ?? document.body, { ...pointer, clientX: 100, clientY: 100 + distance })
  }
  const release = (over: Element | null, pointer: Pointer = MOUSE) => {
    under(over)
    fireEvent.pointerUp(over ?? document.body, { ...pointer, clientX: 100, clientY: 140 })
  }
  const longPress = () => new Promise((resolve) => setTimeout(resolve, LONG_PRESS_MS + 50))
  /** Ce que le doigt touche sur la ligne du curry : le nom du plat, au fond du bouton. */
  const touchable = () => within(row()).getByText('curry')
  /** Le dessus d'une cible, sa pastille « Mettre ici » : le navigateur trouve l'élément le plus profond. */
  const topOf = (element: HTMLElement) => element.firstElementChild!

  it('à la souris, la carte glissée sur un repas s’y déplace : la même écriture qu’au clavier, sans feuille', async () => {
    const api = moveApi({ before: withCurry() })
    await opens()

    press(row())
    drag(null)

    await waitFor(() => expect(bubbleText()).toBe('Curry va où ? Touche le repas visé.'))
    expect(targets()).toHaveLength(12)
    expect(carried()).toHaveTextContent('curry')
    expect(carried()).toHaveAttribute('aria-hidden', 'true')
    drag(topOf(target(...TUESDAY_LUNCH)))
    expect(target(...TUESDAY_LUNCH)).toHaveAttribute('data-over')
    expect(target('mardi 17', 'dinner')).not.toHaveAttribute('data-over')

    release(topOf(target(...TUESDAY_LUNCH)))

    await waitFor(() => expect(bubbleText()).toBe('Curry mardi midi.'))
    expect(api.sent).toHaveLength(1)
    expect(api.sent[0]!.body).toMatchObject({ from: { day: WEDNESDAY, meal: 'dinner' }, to: { day: TUESDAY, meal: 'lunch' } })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(carried()).toBeNull()
    // Aucun clic n'a suivi le lâcher : le prochain, plus tard, n'est pas avalé.
    await new Promise((resolve) => setTimeout(resolve, 0))
    fireEvent.click(row('mardi 17, midi\u202f: curry, pour Sam et Léa'))
    expect(await screen.findByRole('dialog')).toBeVisible()
  })

  it('un appui qui bouge à peine reste un toucher : la feuille s’ouvre, rien ne se prend', async () => {
    moveApi({ before: withCurry() })
    await opens()

    press(row())
    drag(null, MOUSE, 6)
    release(null)
    fireEvent.click(row())

    const sheet = await screen.findByRole('dialog')
    expect(targets()).toEqual([])
    expect(carried()).toBeNull()
    // Le toucher a fini son geste : la souris qui passe ensuite, sans appuyer, n'emporte rien ; appuyée, elle glisse la carte.
    fireEvent(sheet, new Event('cancel', { cancelable: true }))
    await closed()
    drag(null)
    expect(targets()).toEqual([])
    press(row())
    drag(null)
    expect(targets()).toHaveLength(12)
  })

  it('lâchée hors d’un repas, la carte revient à sa ligne : rien n’est écrit, et le clic du lâcher n’ouvre pas sa feuille', async () => {
    const api = moveApi({ before: withCurry() })
    await opens()
    press(row())
    drag(null)
    await waitFor(() => expect(targets()).toHaveLength(12))

    release(screen.getByRole('heading', { level: 1 }))
    fireEvent.click(row())

    expect(targets()).toEqual([])
    expect(carried()).toBeNull()
    expect(bubbleText()).not.toContain('va où')
    expect(document.activeElement).toBe(row())
    expect(screen.queryByRole('dialog')).toBeNull()
    // Seul le clic de ce lâcher est avalé : le suivant ouvre la feuille.
    await new Promise((resolve) => setTimeout(resolve, 0))
    fireEvent.click(row())
    expect(await screen.findByRole('dialog')).toBeVisible()
    expect(api.sent).toEqual([])
  })

  it('au doigt, un appui long prend la carte et la page ne défile plus ; avant, le doigt qui bouge fait défiler la page', async () => {
    const api = moveApi({ before: withCurry() })
    await opens()

    const first = touchable()
    press(first, FINGER)
    expect(fireEvent.touchMove(first)).toBe(true)
    drag(null, FINGER)
    await longPress()
    expect(targets()).toEqual([])
    release(null, FINGER)

    // Le doigt reste sur ce qu'il a touché, même quand la ligne, prise, n'est plus un bouton : c'est là que vont ses évènements.
    const second = touchable()
    press(second, FINGER)
    await waitFor(() => expect(targets()).toHaveLength(12))
    expect(second.isConnected).toBe(false)
    expect(fireEvent.touchMove(second)).toBe(false)
    drag(topOf(target(...TUESDAY_LUNCH)), FINGER)
    release(topOf(target(...TUESDAY_LUNCH)), FINGER)

    await waitFor(() => expect(bubbleText()).toBe('Curry mardi midi.'))
    expect(api.sent).toHaveLength(1)
    expect(fireEvent.touchMove(second)).toBe(true)
  })

  it('le doigt posé longtemps puis levé sans bouger : la carte revient, sans menu ni feuille', async () => {
    const api = moveApi({ before: withCurry() })
    await opens()

    const touched = touchable()
    press(touched, FINGER)
    await waitFor(() => expect(targets()).toHaveLength(12))
    expect(fireEvent.contextMenu(touched)).toBe(false)
    release(screen.getByText(plain(CURRY_ROW)), FINGER)
    fireEvent.click(row())

    expect(targets()).toEqual([])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fireEvent.contextMenu(touched)).toBe(true)
    expect(api.sent).toEqual([])
  })

  it('le doigt levé à l’instant où la carte est prise : elle revient quand même à sa ligne', async () => {
    const api = moveApi({ before: withCurry() })
    await opens()

    // Levé dès que les cibles paraissent, avant que React ait fini son rendu : la prise de la carte vient d'un minuteur, hors d'un
    // évènement, et ses effets passifs passent plus tard.
    const lifted = new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        if (targets().length === 0) return
        observer.disconnect()
        release(document.body, FINGER)
        resolve()
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    press(touchable(), FINGER)
    await lifted

    expect(targets()).toEqual([])
    expect(row()).toBeVisible()
    expect(api.sent).toEqual([])
  })

  it('une interruption du système (pointercancel) ou Échap pendant qu’on glisse : rien ne bouge', async () => {
    const api = moveApi({ before: withCurry() })
    const user = userEvent.setup()
    mountWeek()
    await screen.findByRole('region', { name: 'mar. 17' })

    press(row())
    drag(null)
    await waitFor(() => expect(targets()).toHaveLength(12))
    fireEvent.pointerCancel(document.body, MOUSE)
    expect(targets()).toEqual([])
    expect(carried()).toBeNull()

    press(row())
    drag(null)
    await waitFor(() => expect(targets()).toHaveLength(12))
    drag(topOf(target(...TUESDAY_LUNCH)))
    await user.keyboard('{Escape}')
    expect(targets()).toEqual([])
    expect(carried()).toBeNull()
    // Échap a fini le geste : le lâcher qui suit n'est plus celui d'une carte, et son clic fait ce que fait un clic.
    release(screen.getByText('mardi 17, midi : rien de prévu'))
    fireEvent.click(row())
    const sheet = await screen.findByRole('dialog')
    expect(sheet).toBeVisible()
    // Le déplacement suivant, au clavier, ne retrouve ni la carte qu'on portait, ni le repas qu'elle survolait.
    await user.click(within(sheet).getByRole('button', { name: texts.meal.move }))
    await waitFor(() => expect(targets()).toHaveLength(12))
    expect(carried()).toBeNull()
    expect(target(...TUESDAY_LUNCH)).not.toHaveAttribute('data-over')
    expect(api.sent).toEqual([])
  })

  it('le « Pas noté. » d’un changement refusé ne suit pas la carte qu’on glisse ensuite', async () => {
    moveApi({ before: withCurry() })
    serveur.use(http.post(`${API}/meal-changes`, () => refusal(400, 'requete_invalide')))
    const { user } = await opens()
    await user.click(row())
    const sheet = await screen.findByRole('dialog')
    await user.click(within(sheet).getByRole('button', { name: texts.meal.away }))
    expect(await within(sheet).findByText(texts.write.refused)).toBeVisible()
    fireEvent(sheet, new Event('cancel', { cancelable: true }))
    await closed()

    press(row())
    drag(null)

    expect(targets()).toHaveLength(12)
    expect(screen.queryByText(texts.write.refused)).toBeNull()
  })

  it('quitter l’écran pendant qu’on glisse ne laisse rien derrière : la page défile de nouveau', async () => {
    moveApi({ before: withCurry() })
    const { unmount } = await opens()
    const touched = touchable()
    press(touched, FINGER)
    await waitFor(() => expect(targets()).toHaveLength(12))

    unmount()

    expect(fireEvent.touchMove(touched)).toBe(true)
    expect(fireEvent.contextMenu(touched)).toBe(true)
  })

  it('ni le bouton droit, ni un second doigt, ni une ligne sans carte ne prennent rien ; un autre pointeur ne touche pas au geste', async () => {
    const api = moveApi({ before: withCurry({ meals: { 2: { dinner: [{ people: [SAM, LEA], state: 'away' }] } } }) })
    await opens()

    press(row(), { ...MOUSE, button: 2 })
    drag(null)
    expect(targets()).toEqual([])
    release(null)
    press(row('mardi 17, soir\u202f: pas là'))
    drag(null)
    expect(targets()).toEqual([])
    release(null)
    press(row(), { ...FINGER, isPrimary: false })
    await longPress()
    expect(targets()).toEqual([])
    release(null, FINGER)

    // Un autre pointeur ne touche pas au geste de la souris : il ne la fait pas prendre la carte, ni ne la lâche ou l'interrompt.
    press(row())
    drag(null, FINGER)
    expect(targets()).toEqual([])
    drag(null)
    expect(targets()).toHaveLength(12)
    fireEvent.pointerCancel(document.body, FINGER)
    release(topOf(target(...TUESDAY_LUNCH)), FINGER)
    expect(targets()).toHaveLength(12)
    release(topOf(target('mardi 17', 'dinner')))
    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]!.body.to).toMatchObject({ day: TUESDAY, meal: 'dinner' })
  })

  it('un geste à la fois : un doigt posé pendant que la souris appuie ne prend rien', async () => {
    moveApi({ before: withCurry() })
    await opens()

    press(row())
    press(row(), FINGER)
    await longPress()

    expect(targets()).toEqual([])
  })

  it('tant qu’un changement attend le réseau, aucune carte ne se prend : sa réponse doit trouver sa feuille', async () => {
    const api = moveApi({ before: withCurry() })
    const { user } = await opens()
    onlineManager.setOnline(false)
    await user.click(row())
    const sheet = await screen.findByRole('dialog')
    await user.click(within(sheet).getByRole('button', { name: texts.meal.away }))
    expect(await within(sheet).findByText(texts.write.pending)).toBeVisible()
    fireEvent(sheet, new Event('cancel', { cancelable: true }))
    await closed()

    press(row())
    drag(null)
    release(null)
    const touched = touchable()
    press(touched, FINGER)
    await longPress()

    expect(targets()).toEqual([])
    expect(bubbleText()).not.toContain('va où')
    // Le geste refusé n'est plus rien : le doigt fait défiler la page, et le toucher qui suit ouvre la feuille.
    expect(fireEvent.touchMove(touched)).toBe(true)
    release(null, FINGER)
    fireEvent.click(row())
    expect(await screen.findByRole('dialog')).toBeVisible()
    expect(api.sent).toEqual([])
  })
})
