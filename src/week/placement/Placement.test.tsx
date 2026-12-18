import { onlineManager } from '@tanstack/react-query'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { FillMeals, PlacementProposal, PlacementWritten } from '../../api/ressources/placement'
import type { Week } from '../../api/ressources/week'
import { etats } from '../../textes/etats'
import { fridge } from '../../textes/fridge'
import { week as texts } from '../../textes/week'
import { verifieAxe } from '../../test/axe'
import { assignment, DISHES, proposal, together } from '../../test/placement'
import { API, bubbleText, ME, mountWeek, plain } from '../../test/week-screen'
import { day, LEA, week } from '../../test/week'
import { dayHeadingId } from '../days'
import { previewWeek } from './plan'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
})
afterAll(() => serveur.close())

const FRESH = week({ bubble: { kind: 'fresh_portions', count: 10 }, fresh: { count: 10, cursor: 'curseur-1' } })

/** Ce que le serveur rend après une écriture : la semaine d'aujourd'hui à dans six jours, telle que `after`, et les parts neuves lues. */
function writtenFrom(after: Week): PlacementWritten {
  return {
    outcome: 'done',
    week_patch: {
      today: after.today,
      server_now: after.server_now,
      valid_until: after.valid_until,
      people: after.people,
      days: after.days.filter((candidate) => candidate.day >= after.today && candidate.day <= day(6)),
      bubble: { kind: 'all_set', next: null, covered_until: null },
    },
    fresh: { count: 0, cursor: 'curseur-2' },
  }
}

type Sent = { path: string; key: string | null; body: Record<string, unknown> }

/**
 * Le placement côté serveur : `proposals` rendues dans l'ordre (la dernière ensuite), les écritures notées dans `sent`. `placed` répond à
 * « Ça me va », `answered` à « Je change » et « Je le fais » ; par défaut, l'écriture réussit.
 */
function placementApi(
  options: {
    proposals?: PlacementProposal[]
    weeks?: Week[]
    placed?: (body: Record<string, unknown>) => Response | Promise<Response>
    answered?: () => Response
    /** Ce que rend la lecture du choix des repas, dans l'ordre (le dernier ensuite). */
    settings?: (() => Response)[]
  } = {},
) {
  const { proposals = [proposal()], weeks = [FRESH] } = options
  const { settings = [() => HttpResponse.json({ fill_meals: null })] } = options
  const sent: Sent[] = []
  const reads: URL[] = []
  let weekReads = 0
  let settingsReads = 0
  const placedWeek = () => previewWeek(FRESH, proposals.at(-1)!).week
  const record = async (request: Request) => {
    const body = (await request.json()) as Record<string, unknown>
    sent.push({ path: new URL(request.url).pathname.replace('/api/v1', ''), key: request.headers.get('Idempotency-Key'), body })
    return body
  }
  serveur.use(
    http.get(`${API}/me/week`, () => {
      weekReads += 1
      return HttpResponse.json(weeks[Math.min(weekReads, weeks.length) - 1])
    }),
    http.get(`${API}/me/placement-proposal`, ({ request }) => {
      reads.push(new URL(request.url))
      return HttpResponse.json(proposals[Math.min(reads.length, proposals.length) - 1])
    }),
    http.post(`${API}/me/placements`, async ({ request }) => {
      const body = await record(request)
      return options.placed?.(body) ?? HttpResponse.json(writtenFrom(placedWeek()), { status: 201 })
    }),
    http.post(`${API}/me/placement-answers`, async ({ request }) => {
      await record(request)
      return options.answered?.() ?? HttpResponse.json(writtenFrom(FRESH))
    }),
    http.get(`${API}/me/placement-settings`, () => {
      settingsReads += 1
      return settings[Math.min(settingsReads, settings.length) - 1]!()
    }),
    http.put(`${API}/me/placement-settings`, async ({ request }) => {
      const body = await record(request)
      return HttpResponse.json(body)
    }),
  )
  return { sent, reads, weekReads: () => weekReads }
}

async function opens(options?: { reducedMotion?: boolean }) {
  const user = userEvent.setup()
  const rendu = mountWeek(options)
  await waitFor(() => expect(bubbleText()).toBe('10 parts toutes prêtes ! Je les place dans votre semaine ?'))
  return { user, ...rendu }
}

const button = (name: string) => screen.queryByRole('button', { name })
const dayRegion = (name: string) => screen.getByRole('region', { name })
const spoken = (region: HTMLElement) => within(region).getAllByRole('listitem').map((item) => plain(item.querySelector('.sr-seul')?.textContent ?? null))
const noteItems = () => screen.queryAllByRole('listitem').filter((item) => item.closest('[data-notes]') !== null)
/** Le texte de chaque note, sans ses boutons. */
const notes = () => noteItems().map((item) => plain(item.firstElementChild?.textContent ?? null))
const writeLine = () => plain(document.querySelector('[data-ecriture]')?.textContent ?? null)
const onBubble = () => expect(document.activeElement?.closest('.bulle')).not.toBeNull()
/** Le calque des confettis est-il apparu ? Motion finit ses mouvements aussitôt en test : seul son ajout au DOM se constate. */
function watchConfetti(container: HTMLElement) {
  let thrown = false
  const observer = new MutationObserver((records) => {
    thrown ||= records.some((record) => [...record.addedNodes].some((node) => node instanceof Element && node.matches('[data-confettis]')))
  })
  observer.observe(container, { childList: true, subtree: true })
  return () => thrown
}

const RECAP = 'Vos dîners jusqu’à jeudi. Le frigo d’abord, le congélateur ensuite. Ça te va ?'

describe('Popote place les parts (§ 5.1)', () => {
  it('« Oui, place-les » montre les parts posées et le récapitulatif ; rien n’est écrit avant « Ça me va »', async () => {
    const api = placementApi()
    const { user, container } = await opens()

    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    // Le bouton touché a laissé place à d'autres : le focus va à la bulle, qui dit la proposition.
    onBubble()
    // Le curry vient du congélateur : avant « Ça me va », sa carte dit déjà quand le sortir (§ 5.1).
    expect(spoken(dayRegion('mer. 18'))).toEqual(['mercredi 18, midi : rien de prévu', 'mercredi 18, soir : curry, pour Sam et Léa, à sortir mardi soir, proposé'])
    expect(button(texts.placement.fits)).not.toBeNull()
    expect(button(texts.placement.change)).not.toBeNull()
    expect(api.sent).toEqual([])
    expect(await verifieAxe(container)).toEqual([])
  })

  it('venue du rangement (« Oui, place-les » déjà dit), la semaine propose le placement sans reposer la question, une fois', async () => {
    const api = placementApi()
    const { router } = mountWeek()
    void router.navigate({ to: '/semaine', state: { placePortions: true } })

    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    expect(api.reads).toHaveLength(1)
    expect(router.state.location.state.placePortions).toBeUndefined()
  })

  it('venue du rangement quand plus rien n’est à placer, la semaine dit sa bulle et ne propose rien', async () => {
    const api = placementApi({ weeks: [week({ bubble: { kind: 'all_set', next: null, covered_until: null } })] })
    const { router } = mountWeek()
    void router.navigate({ to: '/semaine', state: { placePortions: true } })

    await waitFor(() => expect(router.state.location.state.placePortions).toBeUndefined())
    expect(bubbleText()).not.toBe(RECAP)
    expect(api.reads).toEqual([])
  })

  it('venue du rangement quand la bulle dit autre chose (une part prise), les parts neuves sont proposées quand même', async () => {
    const taken: Week['bubble'] = { kind: 'part_taken', ids: ['avis-1'], taker_first_name: 'Léa', dish_short_name: 'Curry', lost_meals: [], replacement: null }
    const api = placementApi({ weeks: [{ ...FRESH, bubble: taken }] })
    const { router } = mountWeek()
    void router.navigate({ to: '/semaine', state: { placePortions: true } })

    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    expect(api.reads).toHaveLength(1)
    expect(router.state.location.state.placePortions).toBeUndefined()
  })

  it('« Ça me va » écrit la proposition telle quelle, fête la semaine prête et mène au premier jour rempli', async () => {
    const api = placementApi()
    const { user, container } = await opens({ reducedMotion: false })
    await user.click(button(texts.placement.placeThem(10))!)
    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    const confetti = watchConfetti(container)

    await user.click(button(texts.placement.fits)!)

    await waitFor(() => expect(bubbleText()).toBe('C’est posé ! Je te dirai quand sortir les parts de curry.'))
    expect(screen.getByText(texts.placement.stamp)).toBeVisible()
    await waitFor(() => expect(confetti()).toBe(true))
    await waitFor(() => expect(document.activeElement?.id).toBe(dayHeadingId(day(0))))
    const [write] = api.sent
    const placed = proposal().assignments
    expect(api.sent).toHaveLength(1)
    expect(write).toEqual({
      path: '/me/placements',
      key: expect.stringMatching(/^"[0-9a-f-]{36}"$/),
      body: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        fresh_cursor: 'curseur-1',
        assignments: placed.map(({ day: placedDay, meal, person_id, portion_id, portion_version, slot_version }) => ({
          day: placedDay,
          meal,
          person_id,
          portion_id,
          portion_version,
          slot_version,
        })),
      },
    })
    // La semaine est celle que l'API a rendue : les parts ne sont plus « proposées ».
    expect(spoken(dayRegion('mer. 18'))).toEqual(['mercredi 18, midi : rien de prévu', 'mercredi 18, soir : curry, pour Sam et Léa, à sortir mardi soir'])
  })

  it('le tampon « Semaine prête » s’en va après s’être posé : il ne cache pas le bas de la semaine', async () => {
    placementApi()
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await user.click(await screen.findByRole('button', { name: texts.placement.fits }))

    await screen.findByText(texts.placement.stamp)
    await waitFor(() => expect(screen.queryByText(texts.placement.stamp)).toBeNull(), { timeout: 3000 })
    expect(bubbleText()).toBe('C’est posé ! Je te dirai quand sortir les parts de curry.')
  })

  it('une seule part congelée posée : « Je te dirai quand sortir la part de curry. »', async () => {
    placementApi({ proposals: [proposal({ assignments: [...together(0, 'lasagnes'), assignment(3, 'curry', { portion_state: 'freezer' })] })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await user.click(await screen.findByRole('button', { name: texts.placement.fits }))

    await waitFor(() => expect(bubbleText()).toBe('C’est posé ! Je te dirai quand sortir la part de curry.'))
  })

  it('avec le mouvement réduit, la semaine prête ne lance pas de confettis', async () => {
    placementApi()
    const { user, container } = await opens({ reducedMotion: true })
    await user.click(button(texts.placement.placeThem(10))!)
    const fits = await screen.findByRole('button', { name: texts.placement.fits })
    const confetti = watchConfetti(container)
    await user.click(fits)

    await waitFor(() => expect(container.querySelector('[data-tampon="arrive"]')).not.toBeNull())
    expect(confetti()).toBe(false)
  })

  it('un double appui sur « Ça me va » n’écrit qu’une fois', async () => {
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    const api = placementApi()
    serveur.use(
      http.post(`${API}/me/placements`, async ({ request }) => {
        api.sent.push({ path: '/me/placements', key: request.headers.get('Idempotency-Key'), body: (await request.json()) as Record<string, unknown> })
        await held
        return HttpResponse.json(writtenFrom(previewWeek(FRESH, proposal()).week), { status: 201 })
      }),
    )
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    const fits = await screen.findByRole('button', { name: texts.placement.fits })

    // Deux appuis dans la même tâche, comme un double clic au navigateur : l'état de la mutation n'a pas encore été rendu.
    fireEvent.click(fits)
    fireEvent.click(fits)
    await user.click(fits)
    release()

    await waitFor(() => expect(bubbleText()).toBe('C’est posé ! Je te dirai quand sortir les parts de curry.'))
    expect(api.sent).toHaveLength(1)
  })

  it('« La semaine a changé. » : rien n’est écrit, la nouvelle proposition remplace l’aperçu', async () => {
    const changed = proposal({ assignments: together(1, 'gratin'), fresh_cursor: 'curseur-1' })
    const api = placementApi({
      placed: () =>
        HttpResponse.json(
          {
            type: 'https://popote.app/problemes/semaine-changee',
            title: 'La semaine a changé',
            status: 409,
            code: 'semaine_changee',
            detail: 'Une part n’est plus libre.',
            instance: 'req-1',
            // Entre-temps, Léa a posé du chili ce soir : la semaine rendue le porte.
            ...writtenFrom(previewWeek(FRESH, proposal({ assignments: together(0, 'chili') })).week),
            proposal: changed,
          },
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await user.click(await screen.findByRole('button', { name: texts.placement.fits }))

    await waitFor(() => expect(bubbleText()).toBe('La semaine a changé. Je refais ma proposition. Demain soir, gratin pour vous deux. Ça te va ?'))
    expect(spoken(dayRegion('Demain'))).toEqual(['lundi 16, midi : rien de prévu', 'lundi 16, soir : gratin, pour Sam et Léa, proposé'])
    expect(spoken(dayRegion('mer. 18'))).toEqual(['mercredi 18, midi : rien de prévu', 'mercredi 18, soir : rien de prévu'])
    expect(spoken(dayRegion('Aujourd’hui'))).toEqual(['dimanche 15, midi : pas noté', 'dimanche 15, soir : chili, pour Sam et Léa'])
    expect(writeLine()).toBe('')

    await user.click(button(texts.placement.fits)!)
    await waitFor(() => expect(api.sent).toHaveLength(2))
    const [first, second] = api.sent
    expect(second?.key).not.toBe(first?.key)
    expect(second?.body.id).not.toBe(first?.body.id)
    expect(second?.body.assignments).toHaveLength(2)
  })

  it('« Place-les » ne propose que les parts du plat de la bulle', async () => {
    const unplaced = week({ bubble: { kind: 'unplaced_portions', count: 2, dish_id: DISHES.gratin.dish_id, dish_short_name: 'gratin', due_on: day(3), freezable: 'no' } })
    const api = placementApi({ weeks: [unplaced], proposals: [proposal({ assignments: together(2, 'gratin') })] })
    const user = userEvent.setup()
    mountWeek()
    await user.click(await screen.findByRole('button', { name: texts.placement.placeThese(2) }))

    await waitFor(() => expect(bubbleText()).toBe('Mardi soir, gratin pour vous deux. Ça te va ?'))
    expect(api.reads.map((url) => url.searchParams.get('dish_id'))).toEqual([DISHES.gratin.dish_id])
  })

  it.each([
    ['un seul repas, à deux', together(0, 'gratin'), 'Ce soir, gratin pour vous deux. Ça te va ?'],
    ['un seul repas, celui de l’autre', [assignment(1, 'gratin', { person_id: LEA })], 'Demain soir, gratin pour Léa. Ça te va ?'],
    ['un seul repas, deux plats', [assignment(2, 'gratin'), assignment(2, 'chili', { person_id: LEA })], 'Mardi soir, gratin pour toi, chili pour Léa. Ça te va ?'],
    ['mes seuls repas', [assignment(1, 'gratin'), assignment(2, 'gratin')], 'Tes dîners jusqu’à mardi. Ça te va ?'],
    ['les seuls repas de l’autre', [assignment(1, 'gratin', { person_id: LEA }), assignment(2, 'gratin', { person_id: LEA })], 'Les dîners de Léa jusqu’à mardi. Ça te va ?'],
  ])('le récapitulatif dit ce qui est rempli : %s', async (_cas, assignments, recap) => {
    placementApi({ proposals: [proposal({ assignments })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe(recap))
  })

  it('des repas d’aujourd’hui seulement : « jusqu’à ce soir », jamais « jusqu’à aujourd’hui »', async () => {
    const morning = week({ bubble: { kind: 'fresh_portions', count: 10 }, fresh: { count: 10, cursor: 'curseur-1' }, lunchPassed: false })
    placementApi({ weeks: [morning], proposals: [proposal({ assignments: [...together(0, 'gratin', { meal: 'lunch' }), ...together(0, 'gratin')] })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe('Vos repas jusqu’à ce soir. Ça te va ?'))
  })

  it.each([
    ['yes', texts.placement.freezeThem(2)],
    ['check', `${texts.placement.freezeThem(2)} ${fridge.toCheck}`],
  ] as const)('« Congèle-les » ouvre « Congeler » sur la fiche du plat quand il est permis (%s), sans rien écrire', async (freezable, name) => {
    const bubble = { kind: 'unplaced_portions', count: 2, dish_id: DISHES.lasagnes.dish_id, dish_short_name: 'lasagnes', due_on: day(3), freezable } as const
    const api = placementApi({ weeks: [week({ bubble })] })
    // La fiche qui s'ouvre se lit ailleurs (`DishSheet.test`) : ici, seule l'adresse compte.
    const unanswered = () => new Promise<never>(() => {})
    serveur.use(http.get(`${API}/dishes/:dishId`, unanswered), http.get(`${API}/household`, unanswered), http.get(`${API}/me/fridge`, unanswered))
    const { router } = mountWeek()

    const freeze = await screen.findByRole('link', { name })
    expect(freeze).toHaveAttribute('href', `/frigo/plat/${DISHES.lasagnes.dish_id}`)
    expect(screen.getByRole('button', { name: texts.placement.placeThese(2) })).toBeVisible()
    await userEvent.setup().click(freeze)

    await waitFor(() => expect(router.state.location.pathname).toBe(`/frigo/plat/${DISHES.lasagnes.dish_id}`))
    expect(router.state.location.state.freezeFree).toEqual({ wontLast: null })
    expect(api.sent).toEqual([])
  })

  it('« Congèle-les » n’est pas offert quand le plat ne se congèle pas', async () => {
    const bubble = { kind: 'unplaced_portions', count: 2, dish_id: DISHES.gratin.dish_id, dish_short_name: 'gratin', due_on: day(3), freezable: 'no' } as const
    placementApi({ weeks: [week({ bubble })] })
    mountWeek()

    expect(await screen.findByRole('button', { name: texts.placement.placeThese(2) })).toBeVisible()
    expect(screen.queryByRole('link', { name: texts.placement.freezeThem(2) })).toBeNull()
  })

  it('pour une seule part, les réponses s’accordent avec la question : « Je la place… ? » « Oui, place-la »', async () => {
    placementApi({ weeks: [week({ bubble: { kind: 'fresh_portions', count: 1 }, fresh: { count: 1, cursor: 'curseur-1' } })] })
    mountWeek()
    expect(await screen.findByRole('button', { name: 'Oui, place-la' })).toBeVisible()
  })

  it('une seule part qu’aucun repas ne prend : « Place-la », « Congèle-la »', async () => {
    const bubble = { kind: 'unplaced_portions', count: 1, dish_id: DISHES.lasagnes.dish_id, dish_short_name: 'lasagnes', due_on: day(3), freezable: 'yes' } as const
    placementApi({ weeks: [week({ bubble })] })
    mountWeek()

    expect(await screen.findByRole('button', { name: 'Place-la' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Congèle-la' })).toBeVisible()
  })
})

describe('Popote place les parts : la première fois (§ 5.1)', () => {
  it('« Je remplis quels repas ? » : les soirs cochés ; « C’est ça » note le choix, puis propose', async () => {
    const api = placementApi({ proposals: [proposal({ state: 'needs_meals', assignments: [] }), proposal()] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    const sheet = await screen.findByRole('dialog', { name: texts.placement.fillMeals.title })
    expect(bubbleText()).toBe(plain(texts.placement.fillMeals.title))
    expect(within(sheet).getByRole('checkbox', { name: texts.placement.fillMeals.dinners })).toBeChecked()
    expect(within(sheet).getByRole('checkbox', { name: texts.placement.fillMeals.lunches })).not.toBeChecked()
    expect(within(sheet).getByText(texts.placement.fillMeals.remember)).toBeVisible()
    await user.click(within(sheet).getByRole('checkbox', { name: texts.placement.fillMeals.lunches }))
    await user.click(within(sheet).getByRole('button', { name: texts.placement.fillMeals.confirm }))

    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    expect(api.sent).toEqual([{ path: '/me/placement-settings', key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { fill_meals: { lunch: true, dinner: true } } }])
    expect(api.reads).toHaveLength(2)
    // La bulle de la semaine ne regarde que les repas à remplir (§ 5) : elle se relit avec le nouveau choix.
    await waitFor(() => expect(api.weekReads()).toBe(2))
  })

  it('« C’est ça » ferme la feuille : le focus va à la bulle, qui dit la proposition, pas à « Oui, place-les » parti entre-temps', async () => {
    // Un navigateur rend la page derrière un dialogue modal inerte, et à sa fermeture rend le focus à ce qui l'avait avant lui : ici
    // « Oui, place-les », parti entre-temps, si bien que le focus tombe sur la page. jsdom ne fait ni l'un ni l'autre : la fermeture le
    // laisse ici tomber, comme le navigateur.
    const close = HTMLDialogElement.prototype.close
    const closing = vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (this: HTMLDialogElement, returnValue?: string) {
      close.call(this, returnValue)
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    onTestFinished(() => closing.mockRestore())
    placementApi({ proposals: [proposal({ state: 'needs_meals', assignments: [] }), proposal()] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    const sheet = await screen.findByRole('dialog', { name: texts.placement.fillMeals.title })

    await user.click(within(sheet).getByRole('button', { name: texts.placement.fillMeals.confirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bubbleText()).toBe(RECAP)
    onBubble()
  })

  it('sans aucun repas coché, « C’est ça » ne se touche pas, et la feuille dit pourquoi', async () => {
    placementApi({ proposals: [proposal({ state: 'needs_meals', assignments: [] })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    const sheet = await screen.findByRole('dialog', { name: texts.placement.fillMeals.title })

    await user.click(within(sheet).getByRole('checkbox', { name: texts.placement.fillMeals.dinners }))

    expect(within(sheet).getByRole('button', { name: texts.placement.fillMeals.confirm })).toBeDisabled()
    expect(within(sheet).getByRole('status')).toHaveTextContent('Coche au moins un repas : sinon, je n’ai rien à remplir.')
  })

  it('la question n’est posée qu’une fois : si la proposition la redemande, la feuille ne rouvre pas', async () => {
    const api = placementApi({ proposals: [proposal({ state: 'needs_meals', assignments: [] })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    const sheet = await screen.findByRole('dialog', { name: texts.placement.fillMeals.title })
    await user.click(within(sheet).getByRole('button', { name: texts.placement.fillMeals.confirm }))

    await waitFor(() => expect(bubbleText()).toBe(texts.placement.unread))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.reads).toHaveLength(2)
  })
})

describe('Popote place les parts : « … » (§ 5.1)', () => {
  const fillMeals = (fill_meals: FillMeals | null) => () => HttpResponse.json({ fill_meals })
  async function openMore(user: ReturnType<typeof userEvent.setup>) {
    await user.click(button(texts.more)!)
    return screen.findByRole('dialog', { name: texts.more })
  }
  async function openSetting(user: ReturnType<typeof userEvent.setup>) {
    await user.click(within(await openMore(user)).getByRole('button', { name: texts.placement.fillMealsSetting }))
    return screen.findByRole('dialog', { name: texts.placement.fillMeals.title })
  }
  const box = (sheet: HTMLElement, name: string) => within(sheet).findByRole('checkbox', { name })

  it('« Les repas à remplir » montre le choix noté ; « C’est ça » le change, sans rien proposer, et la bulle le suit', async () => {
    const api = placementApi({
      settings: [fillMeals({ lunch: true, dinner: false })],
      weeks: [FRESH, week({ bubble: { kind: 'all_set', next: null, covered_until: null } })],
    })
    const { user, container } = await opens()

    const sheet = await openSetting(user)
    expect(await box(sheet, texts.placement.fillMeals.lunches)).toBeChecked()
    expect(await box(sheet, texts.placement.fillMeals.dinners)).not.toBeChecked()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(await box(sheet, texts.placement.fillMeals.dinners))
    await user.click(within(sheet).getByRole('button', { name: texts.placement.fillMeals.confirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.sent).toEqual([{ path: '/me/placement-settings', key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { fill_meals: { lunch: true, dinner: true } } }])
    await waitFor(() => expect(bubbleText()).toBe(texts.bubble.nothingToDo))
    expect(api.reads).toEqual([])
  })

  it('aucun repas, comme dans Réglages › La cuisine : la feuille dit que Popote ne remplira rien, et « C’est ça » le note', async () => {
    const api = placementApi({ settings: [fillMeals({ lunch: true, dinner: false })] })
    const { user } = await opens()
    const sheet = await openSetting(user)

    await user.click(await box(sheet, texts.placement.fillMeals.lunches))

    expect(within(sheet).getByRole('status')).toHaveTextContent('Aucun repas coché : je ne remplirai rien pour toi.')
    await user.click(within(sheet).getByRole('button', { name: texts.placement.fillMeals.confirm }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.sent).toEqual([{ path: '/me/placement-settings', key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { fill_meals: { lunch: false, dinner: false } } }])
  })

  it('un choix jamais fait se lit « les soirs » : ce que le placement remplit d’office', async () => {
    placementApi({ settings: [fillMeals(null)] })
    const { user } = await opens()

    const sheet = await openSetting(user)

    expect(await box(sheet, texts.placement.fillMeals.dinners)).toBeChecked()
    expect(await box(sheet, texts.placement.fillMeals.lunches)).not.toBeChecked()
  })

  it('le choix se relit à chaque ouverture : celui fait depuis un autre appareil ne s’y montre pas sous l’ancien', async () => {
    placementApi({ settings: [fillMeals({ lunch: false, dinner: true }), fillMeals({ lunch: true, dinner: false })] })
    const { user } = await opens()
    const first = await openSetting(user)
    expect(await box(first, texts.placement.fillMeals.dinners)).toBeChecked()
    // Échap : jsdom n'en fait pas le `cancel` du navigateur.
    fireEvent(first, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const second = await openSetting(user)

    expect(await box(second, texts.placement.fillMeals.lunches)).toBeChecked()
    expect(await box(second, texts.placement.fillMeals.dinners)).not.toBeChecked()
  })

  it('le choix ne se lit pas : la feuille le dit, sans cases inventées ; « Réessayer » le relit', async () => {
    placementApi({ settings: [() => HttpResponse.json({ code: 'erreur_interne' }, { status: 500 }), fillMeals({ lunch: true, dinner: true })] })
    const { user } = await opens()

    const sheet = await openSetting(user)

    expect(await within(sheet).findByText(texts.placement.fillMeals.unread)).toBeVisible()
    expect(within(sheet).queryByRole('checkbox')).toBeNull()
    await user.click(within(sheet).getByRole('button', { name: etats.reessayer }))
    expect(await box(sheet, texts.placement.fillMeals.lunches)).toBeChecked()
  })

  it('le choix refusé : « Pas noté. », la feuille reste ouverte', async () => {
    placementApi({ settings: [fillMeals({ lunch: false, dinner: true })] })
    serveur.use(http.put(`${API}/me/placement-settings`, () => HttpResponse.json({ code: 'requete_invalide' }, { status: 422 })))
    const { user } = await opens()
    const sheet = await openSetting(user)
    await user.click(await box(sheet, texts.placement.fillMeals.lunches))

    await user.click(within(sheet).getByRole('button', { name: texts.placement.fillMeals.confirm }))

    expect(await within(sheet).findByText(texts.write.refused)).toBeVisible()
    expect(screen.getByRole('dialog', { name: texts.placement.fillMeals.title })).toBe(sheet)
  })

  it('« Replace le reste » relance la proposition sur tous les repas encore vides', async () => {
    const api = placementApi()
    const { user } = await opens()

    await user.click(within(await openMore(user)).getByRole('button', { name: texts.placement.replaceRest }))

    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    expect(api.reads).toHaveLength(1)
    expect(api.reads[0]!.searchParams.has('dish_id')).toBe(false)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // La feuille du choix ne s'ouvre pas derrière celle de « … » une fois redescendue.
    await expect(screen.findByRole('dialog', {}, { timeout: 500 })).rejects.toThrow('Unable to find role="dialog"')
  })

  it('tant qu’une écriture du placement part, « Replace le reste » ne se touche pas', async () => {
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    placementApi()
    serveur.use(
      http.post(`${API}/me/placement-answers`, async () => {
        await held
        return HttpResponse.json(writtenFrom(FRESH))
      }),
    )
    const { user } = await opens()
    await user.click(button(texts.placement.myself)!)

    const more = await openMore(user)

    expect(within(more).getByRole('button', { name: texts.placement.replaceRest })).toBeDisabled()
    release()
    await waitFor(() => expect(within(more).getByRole('button', { name: texts.placement.replaceRest })).toBeEnabled())
  })
})

describe('Popote place les parts : ce que la proposition dit en plus (§ 5.1)', () => {
  it('les soirs remplis par défaut, ce qui reste libre, ce qui ne tiendra pas ; « Je les congèle ? » quand « Congeler » est permis, sinon pourquoi', async () => {
    placementApi({
      proposals: [
        proposal({
          defaults_for: [{ person_id: LEA, first_name: 'Léa' }],
          left_free: [{ dish: DISHES.chili, state: 'freezer', count: 12 }],
          wont_last: [
            { dish: DISHES.lasagnes, count: 2, due_on: day(2), freezable: 'yes' },
            { dish: DISHES.gratin, count: 1, due_on: day(2), freezable: 'no' },
            { dish: DISHES.curry, count: 3, due_on: day(1), freezable: 'too_late' },
          ],
        }),
      ],
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    expect(notes()).toEqual([
      'Pour Léa, je remplis ses soirs.',
      'Il reste 12 parts de chili au congélateur.',
      '2 parts de lasagnes ne tiendront pas. Je les congèle ?',
      'Une part de gratin ne tiendra pas. Ce plat ne se congèle pas.',
      '3 parts de curry ne tiendront pas. Trop tard pour les congeler.',
    ])
    expect(screen.getAllByRole('link', { name: /^Congèle-l/ })).toHaveLength(1)
    expect(within(noteItems()[3]!).queryByRole('button')).toBeNull()
    expect(within(noteItems()[4]!).queryByRole('button')).toBeNull()
  })

  it('une part sortie du congélateur ne tiendra pas : elle a été décongelée, même si le plat se congèle (verif-monde-semaine, l.782)', async () => {
    placementApi({
      proposals: [
        proposal({
          left_free: [
            { dish: DISHES.chili, state: 'freezer', count: 9 },
            { dish: DISHES.chili, state: 'taken_out', count: 1 },
            { dish: DISHES.curry, state: 'taken_out', count: 2 },
          ],
          wont_last: [
            { dish: DISHES.chili, count: 1, due_on: day(1), freezable: 'taken_out' },
            { dish: DISHES.curry, count: 2, due_on: day(1), freezable: 'taken_out' },
          ],
        }),
      ],
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    expect(notes()).toEqual([
      'Il reste 9 parts de chili au congélateur.',
      'Une part de chili ne tiendra pas. Elle a déjà été décongelée : elle ne se recongèle pas.',
      '2 parts de curry ne tiendront pas. Elles ont déjà été décongelées : elles ne se recongèlent pas.',
    ])
    expect(screen.queryByRole('link', { name: /^Congèle-l/ })).toBeNull()
  })

  it.each([
    ['yes', texts.placement.freezeThem(2)],
    ['check', `${texts.placement.freezeThem(2)} ${fridge.toCheck}`],
  ] as const)('« Congèle-les » d’une part qui ne tiendra pas ouvre « Congeler » sur la fiche du plat (%s), sans rien écrire', async (freezable, name) => {
    const api = placementApi({ proposals: [proposal({ wont_last: [{ dish: DISHES.lasagnes, count: 2, due_on: day(2), freezable }] })] })
    const unanswered = () => new Promise<never>(() => {})
    serveur.use(http.get(`${API}/dishes/:dishId`, unanswered), http.get(`${API}/household`, unanswered), http.get(`${API}/me/fridge`, unanswered))
    const { user, router } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    const freeze = await screen.findByRole('link', { name })
    expect(freeze).toHaveAttribute('href', `/frigo/plat/${DISHES.lasagnes.dish_id}`)
    await user.click(freeze)

    await waitFor(() => expect(router.state.location.pathname).toBe(`/frigo/plat/${DISHES.lasagnes.dish_id}`))
    // Les parts que la proposition place sont encore libres tant qu'elle n'est pas acceptée : la fiche les laisse (verif-parcours, l.876).
    const placed = proposal().assignments.filter((placedOne) => placedOne.dish.dish_id === DISHES.lasagnes.dish_id).map((placedOne) => placedOne.portion_id)
    expect(placed).toHaveLength(4)
    expect(router.state.location.state.freezeFree).toEqual({ wontLast: { dueOn: day(2), count: 2, placed } })
    expect(api.sent).toEqual([])
  })

  it('« Non » garde la phrase seule, sans question, et le focus sur elle ; la proposition reste à accepter', async () => {
    const api = placementApi({ proposals: [proposal({ wont_last: [{ dish: DISHES.lasagnes, count: 1, due_on: day(2), freezable: 'yes' }] })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await waitFor(() => expect(notes()).toEqual(['Une part de lasagnes ne tiendra pas. Je la congèle ?']))

    await user.click(within(noteItems()[0]!).getByRole('button', { name: texts.placement.dontFreeze }))

    expect(notes()).toEqual(['Une part de lasagnes ne tiendra pas.'])
    expect(screen.queryByRole('link', { name: texts.placement.freezeThem(1) })).toBeNull()
    expect(document.activeElement).toBe(noteItems()[0])
    expect(button(texts.placement.fits)).toBeEnabled()
    expect(api.sent).toEqual([])
  })

  it('les parts qui ne tiendront pas se disent une fois : « Il reste » ne compte que les autres, les sorties d’abord', async () => {
    placementApi({
      proposals: [
        proposal({
          left_free: [
            { dish: DISHES.lasagnes, state: 'taken_out', count: 1 },
            { dish: DISHES.lasagnes, state: 'fridge', count: 3 },
            { dish: DISHES.gratin, state: 'fridge', count: 2 },
            { dish: DISHES.chili, state: 'freezer', count: 12 },
          ],
          wont_last: [
            { dish: DISHES.lasagnes, count: 2, due_on: day(2), freezable: 'yes' },
            { dish: DISHES.gratin, count: 2, due_on: day(3), freezable: 'yes' },
          ],
        }),
      ],
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe(RECAP))
    expect(notes()).toEqual([
      'Il reste 2 parts de lasagnes au frigo.',
      'Il reste 12 parts de chili au congélateur.',
      '2 parts de lasagnes ne tiendront pas. Je les congèle ?',
      '2 parts de gratin ne tiendront pas. Je les congèle ?',
    ])
  })

  it('aucun repas à remplir de libre avant que les parts ne tournent : Popote dit leur date et où il a cherché, sans prétendre remplir les soirs de l’autre', async () => {
    placementApi({
      proposals: [
        proposal({
          state: 'nothing_to_place',
          assignments: [],
          defaults_for: [{ person_id: LEA, first_name: 'Léa' }],
          left_free: [{ dish: DISHES.gratin, state: 'fridge', count: 2 }],
          wont_last: [{ dish: DISHES.gratin, count: 2, due_on: day(3), freezable: 'yes' }],
        }),
      ],
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe('Aucun repas à remplir n’est libre avant mercredi. Pour en ajouter : « … » puis « Les repas à remplir ».'))
    expect(notes()).toEqual(['2 parts de gratin ne tiendront pas. Je les congèle ?'])
  })

  it('aucun repas à remplir de libre pour des parts qui tournent à des dates différentes : Popote dit la dernière', async () => {
    placementApi({
      proposals: [
        proposal({
          state: 'nothing_to_place',
          assignments: [],
          left_free: [
            { dish: DISHES.gratin, state: 'fridge', count: 2 },
            { dish: DISHES.lasagnes, state: 'fridge', count: 1 },
          ],
          wont_last: [
            { dish: DISHES.lasagnes, count: 1, due_on: day(4), freezable: 'yes' },
            { dish: DISHES.gratin, count: 2, due_on: day(2), freezable: 'yes' },
          ],
        }),
      ],
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe('Aucun repas à remplir n’est libre avant jeudi. Pour en ajouter : « … » puis « Les repas à remplir ».'))
  })

  it('aucun repas à remplir de libre, avec des parts qui tiennent jusqu’au bout : Popote dit le dernier jour rempli et où il a cherché', async () => {
    placementApi({
      proposals: [
        proposal({
          state: 'nothing_to_place',
          assignments: [],
          left_free: [
            { dish: DISHES.gratin, state: 'fridge', count: 2 },
            { dish: DISHES.chili, state: 'freezer', count: 12 },
          ],
          wont_last: [{ dish: DISHES.gratin, count: 2, due_on: day(3), freezable: 'yes' }],
        }),
      ],
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe('Aucun repas à remplir n’est libre d’ici samedi. Pour en ajouter : « … » puis « Les repas à remplir ».'))
  })

  it('les soirs remplis par défaut ne se disent que pour un membre qui reçoit une part', async () => {
    placementApi({
      proposals: [
        proposal({
          assignments: [assignment(0, 'lasagnes'), assignment(1, 'gratin')],
          defaults_for: [{ person_id: LEA, first_name: 'Léa' }],
        }),
      ],
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe('Tes dîners jusqu’à demain. Ça te va ?'))
    expect(notes()).toEqual([])
  })

  it('aucun repas à remplir de libre pour des parts libres : Popote le dit, avec ce qui reste ; « D’accord » ne revient plus sur ces parts', async () => {
    const api = placementApi({ proposals: [proposal({ state: 'nothing_to_place', assignments: [], left_free: [{ dish: DISHES.chili, state: 'freezer', count: 12 }] })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(bubbleText()).toBe('Aucun repas à remplir n’est libre d’ici samedi. Pour en ajouter : « … » puis « Les repas à remplir ».'))
    expect(notes()).toEqual(['Il reste 12 parts de chili au congélateur.'])
    expect(button(texts.placement.fits)).toBeNull()
    await user.click(button(texts.placement.understood)!)

    await waitFor(() => expect(bubbleText()).toBe('Rien à faire pour l’instant.'))
    onBubble()
    expect(api.sent).toEqual([{ path: '/me/placement-answers', key: expect.any(String), body: { id: expect.any(String), choice: 'manual', fresh_cursor: 'curseur-1' } }])
  })

  it('rien à placer ni de parts neuves à dire : « D’accord » ne note rien, et le focus va à la bulle', async () => {
    const api = placementApi({ proposals: [proposal({ state: 'nothing_to_place', assignments: [], fresh_cursor: null })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await waitFor(() => expect(bubbleText()).toBe(texts.placement.nothing))

    await user.click(button(texts.placement.understood)!)

    await waitFor(() => expect(button(texts.placement.understood)).toBeNull())
    onBubble()
    expect(api.sent).toEqual([])
  })
})

describe('Popote place les parts : la personne place à la main (§ 5.1, § 5.2)', () => {
  it('« Je le fais » le dit à l’API avec les parts neuves vues ; la bulle ne les repropose plus', async () => {
    const api = placementApi()
    const { user } = await opens()

    await user.click(button(texts.placement.myself)!)

    await waitFor(() => expect(bubbleText()).toBe('Rien à faire pour l’instant.'))
    expect(api.sent).toEqual([{ path: '/me/placement-answers', key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { id: expect.any(String), choice: 'manual', fresh_cursor: 'curseur-1' } }])
    expect(button(texts.placement.placeThem(10))).toBeNull()
  })

  it('tant que « Je le fais » part, « Oui, place-les » ne lit rien', async () => {
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    const api = placementApi()
    serveur.use(
      http.post(`${API}/me/placement-answers`, async () => {
        await held
        return HttpResponse.json(writtenFrom(FRESH))
      }),
    )
    const { user } = await opens()

    fireEvent.click(button(texts.placement.myself)!)
    fireEvent.click(button(texts.placement.placeThem(10))!)
    await waitFor(() => expect(button(texts.placement.placeThem(10))).toHaveAttribute('aria-disabled', 'true'))
    await user.click(button(texts.placement.placeThem(10))!)
    release()

    await waitFor(() => expect(bubbleText()).toBe('Rien à faire pour l’instant.'))
    expect(api.reads).toEqual([])
  })

  it('« Je change » retire l’aperçu sans rien placer', async () => {
    const api = placementApi()
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await user.click(await screen.findByRole('button', { name: texts.placement.change }))

    await waitFor(() => expect(bubbleText()).toBe('Rien à faire pour l’instant.'))
    expect(spoken(dayRegion('mer. 18'))).toEqual(['mercredi 18, midi : rien de prévu', 'mercredi 18, soir : rien de prévu'])
    expect(api.sent.map((sent) => [sent.path, sent.body.choice])).toEqual([['/me/placement-answers', 'adjust']])
  })

  it('en « Moi seulement », la proposition montre aussi les repas de l’autre : le filtre revient une fois qu’elle est tranchée', async () => {
    placementApi({ proposals: [proposal({ assignments: [assignment(3, 'curry', { person_id: LEA })] })] })
    const { user } = await opens()
    await user.click(button(texts.onlyMe)!)
    expect(button(texts.onlyMe)).toHaveAttribute('aria-pressed', 'true')

    await user.click(button(texts.placement.placeThem(10))!)

    await screen.findByRole('button', { name: texts.placement.fits })
    expect(spoken(dayRegion('mer. 18'))).toContain('mercredi 18, soir : curry, pour Léa, proposé')
    expect(button(texts.onlyMe)).toBeNull()

    await user.click(button(texts.placement.change)!)

    await waitFor(() => expect(button(texts.onlyMe)).toHaveAttribute('aria-pressed', 'true'))
    expect(spoken(dayRegion('mer. 18'))).toEqual(['mercredi 18, midi : rien de prévu', 'mercredi 18, soir : rien de prévu'])
  })
})

describe('Popote place les parts : une écriture pas encore notée (spec « Aujourd’hui », § 5)', () => {
  const placedWeek = () => ({ ...previewWeek(FRESH, proposal()).week, bubble: { kind: 'all_set' as const, next: null, covered_until: null } })

  it('hors ligne : « En attente. », puis l’écriture part au retour du réseau', async () => {
    const api = placementApi()
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    const fits = await screen.findByRole('button', { name: texts.placement.fits })

    onlineManager.setOnline(false)
    await user.click(fits)
    await waitFor(() => expect(writeLine()).toBe('En attente.'))
    expect(api.sent).toEqual([])
    onlineManager.setOnline(true)

    await waitFor(() => expect(bubbleText()).toBe('C’est posé ! Je te dirai quand sortir les parts de curry.'))
    expect(api.sent).toHaveLength(1)
  })

  it('sans réponse : la semaine relue porte les parts, c’est posé', async () => {
    const api = placementApi({ weeks: [FRESH, placedWeek()], placed: () => HttpResponse.error() })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await user.click(await screen.findByRole('button', { name: texts.placement.fits }))

    await waitFor(() => expect(bubbleText()).toBe('C’est posé ! Je te dirai quand sortir les parts de curry.'), { timeout: 8000 })
    expect(api.sent).toHaveLength(3)
    expect(new Set(api.sent.map((sent) => sent.key)).size).toBe(1)
    expect(new Set(api.sent.map((sent) => sent.body.id)).size).toBe(1)
  }, 15_000)

  it('sans réponse, pas posé : « Pas sûr que ce soit noté. » ; « Réessayer » rejoue le même placement', async () => {
    let down = true
    const api = placementApi({ placed: () => (down ? HttpResponse.error() : HttpResponse.json(writtenFrom(placedWeek()), { status: 201 })) })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await user.click(await screen.findByRole('button', { name: texts.placement.fits }))
    await waitFor(() => expect(writeLine()).toBe('Pas sûr que ce soit noté.Réessayer'), { timeout: 8000 })

    down = false
    await user.click(button(texts.write.retry)!)

    await waitFor(() => expect(bubbleText()).toBe('C’est posé ! Je te dirai quand sortir les parts de curry.'))
    expect(api.sent).toHaveLength(4)
    expect(new Set(api.sent.map((sent) => sent.key)).size).toBe(1)
    expect(new Set(api.sent.map((sent) => sent.body.id)).size).toBe(1)
  }, 15_000)

  it('« Réessayer » garde le focus sur la ligne de l’écriture, le temps de l’envoi et après un nouvel échec', async () => {
    let held: Promise<void> | null = null
    let release = () => {}
    placementApi({
      placed: async () => {
        await held
        return HttpResponse.error()
      },
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await user.click(await screen.findByRole('button', { name: texts.placement.fits }))
    await waitFor(() => expect(writeLine()).toBe('Pas sûr que ce soit noté.Réessayer'), { timeout: 8000 })
    const line = document.querySelector<HTMLElement>('[data-ecriture]')!
    held = new Promise((resolve) => (release = resolve))

    await user.click(button(texts.write.retry)!)

    await waitFor(() => expect(button(texts.write.retry)).toBeNull())
    expect(line).toHaveFocus()
    held = null
    release()
    await waitFor(() => expect(button(texts.write.retry)).not.toBeNull(), { timeout: 8000 })
    expect(line.contains(document.activeElement)).toBe(true)
  }, 20_000)

  it('refusé : « Pas noté. » ; l’aperçu reste, et « Ça me va » rejoue la même demande', async () => {
    let refused = true
    const api = placementApi({
      placed: () =>
        refused
          ? HttpResponse.json({ type: 'about:blank', title: 'Erreur', status: 422, detail: '', instance: 'req-2' }, { status: 422, headers: { 'Content-Type': 'application/problem+json' } })
          : HttpResponse.json(writtenFrom(placedWeek()), { status: 201 }),
    })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)
    await user.click(await screen.findByRole('button', { name: texts.placement.fits }))
    await waitFor(() => expect(writeLine()).toBe('Pas noté.Réessayer'))
    expect(bubbleText()).toBe(RECAP)

    refused = false
    await user.click(button(texts.placement.fits)!)

    await waitFor(() => expect(bubbleText()).toBe('C’est posé ! Je te dirai quand sortir les parts de curry.'))
    expect(new Set(api.sent.map((sent) => sent.key)).size).toBe(1)
  })

  it('une part de l’autre se dit sur sa carte', async () => {
    placementApi({ proposals: [proposal({ assignments: [assignment(1, 'curry', { kind: 'other', for_person_id: LEA })] })] })
    const { user } = await opens()
    await user.click(button(texts.placement.placeThem(10))!)

    await waitFor(() => expect(spoken(dayRegion('Demain'))).toEqual(['lundi 16, midi : rien de prévu', 'lundi 16, soir : curry, pour Sam, part de Léa, proposé', 'lundi 16, soir : rien de prévu, pour Léa']))
  })
})
