import { onlineManager } from '@tanstack/react-query'
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chore, ChoreResolution, Today } from '../api/ressources/today'
import { verifieAxe } from '../test/axe'
import { API, bubble, bubbleText, mountHome, plain, potState, rowText } from '../test/home'
import { todayState } from '../test/today'
import { SAM as SAM_ID, week } from '../test/week'

// La chose à faire dans la bulle (spec, § 4.2 et § 12 ; plan, H3) : sur le vrai arbre de routes, contre une fausse API qui tient
// la file des choses du foyer. Les trois cas d'échec (en attente, incertain, refusé) ne se confondent jamais.

configure({ asyncUtilTimeout: 3000 })

const SAM = { id: SAM_ID, email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const portion = (index: number) => `00000000-0000-4000-8000-0000000000c${index}`
const SLOW = 15_000

type Fridge = Today['worlds']['fridge']
const fridge = (overrides: Partial<Fridge>): Fridge => ({ state: 'ok', portions: 18, dishes: 2, to_take_out: 0, to_discard: 0, single_dish: null, ...overrides })

const CHILI = '00000000-0000-4000-8000-0000000000a2'
const CURRY = '00000000-0000-4000-8000-0000000000a3'
const OLD_CHILI: Chore = { kind: 'discard', dish_id: CHILI, dish_short_name: 'chili', portion_ids: [portion(1)], origin: 'taken_out', due_on: '2026-11-07', taken_out_on: '2026-11-05' }
const CHILI_OUT: Chore = { kind: 'take_out', dish_id: CHILI, dish_short_name: 'chili', portion_ids: [portion(2), portion(3)], for: { day: '2026-11-14', meal: 'lunch' } }
const CURRY_OUT: Chore = { kind: 'take_out', dish_id: CURRY, dish_short_name: 'curry', portion_ids: [portion(4)], for: { day: '2026-11-14', meal: 'dinner' } }

/** Une étape de la file : la chose que rend P1, et la tuile Frigo qui va avec. */
type Stage = { chore: Chore | null; fridge: Fridge }

// Une part à jeter, puis deux à sortir pour demain midi, puis une pour demain soir : l'ordre est celui de l'API.
const DISCARD_THEN_TAKE_OUT: Stage[] = [
  { chore: OLD_CHILI, fridge: fridge({ state: 'to_discard', portions: 19, to_discard: 1, to_take_out: 3 }) },
  { chore: CHILI_OUT, fridge: fridge({ state: 'to_take_out', to_take_out: 3 }) },
  { chore: CURRY_OUT, fridge: fridge({ state: 'to_take_out', to_take_out: 1 }) },
  { chore: null, fridge: fridge({}) },
]
const TAKE_OUT_TWICE = DISCARD_THEN_TAKE_OUT.slice(1)
const DISCARD_ONLY: Stage[] = [DISCARD_THEN_TAKE_OUT[0]!, { chore: null, fridge: fridge({ portions: 18 }) }]

const problem = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { type: `https://notre-popote.fr/problemes/${code}`, title: 'Refusé', status, detail: '…', instance: 'req-1', code, ...extra },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )

type Answer = 'resolve' | 'lose' | 'resolve-and-lose' | (() => Response | Promise<Response>)
type UndoAnswer = 'undo' | 'too-late' | (() => Response | Promise<Response>)

/**
 * La fausse API : P1 lit l'étape courante de la file ; régler la chose courante passe à l'étape suivante, une seule fois, et rend
 * la suivante ; une chose qui n'est plus la courante est ignorée (`already_done`). Annuler un « Jeté » revient à l'étape d'avant,
 * une seule fois aussi. `lose` : la requête n'a jamais de réponse ; `resolve-and-lose` : le serveur règle, la réponse se perd.
 */
function household(stages: Stage[], overrides: Partial<Today> = {}) {
  const api = {
    at: 0,
    answer: 'resolve' as Answer,
    undoAnswer: 'undo' as UndoAnswer,
    posts: [] as { key: string | null; body: ChoreResolution }[],
    undos: [] as { id: string; key: string | null }[],
    resolutions: new Map<string, { from: number; undone: boolean }>(),
    reads: 0,
    readsFail: false,
    gate: undefined as Promise<void> | undefined,
    get state(): Today {
      const { chore, fridge: shown } = stages[api.at]!
      const base = todayState(overrides)
      return { ...base, chore, worlds: { ...base.worlds, fridge: shown } }
    },
  }
  const patch = (outcome: 'done' | 'already_done') => ({ chore: api.state.chore, worlds: { fridge: api.state.worlds.fridge }, server_now: '2026-11-13T19:30:00Z', outcome })
  const resolve = ({ kind, portion_ids, confirmed_not_eaten }: ChoreResolution) => {
    const current = stages[api.at]!.chore
    // « Non » à « Tu l’as mangée ? » jette la part, en disant qu'elle n'a pas été mangée.
    const settles = current !== null && (current.kind === kind || (current.kind === 'ask_eaten' && kind === 'discard' && confirmed_not_eaten === true))
    if (!settles || !current.portion_ids.some((id) => portion_ids.includes(id))) {
      return { resolved: 0, skipped: portion_ids.length, resolution_id: null, undo_until: null, patch: patch('already_done') }
    }
    // Comme l'API, P2 rend de quoi annuler « Jeté » comme « Je les sors ».
    const resolutionId = crypto.randomUUID()
    api.resolutions.set(resolutionId, { from: api.at, undone: false })
    api.at += 1
    return { resolved: portion_ids.length, skipped: 0, resolution_id: resolutionId, undo_until: '2026-11-13T19:30:30Z', patch: patch('done') }
  }
  server.use(
    http.get(`${API}/me/today`, () => {
      api.reads += 1
      return api.readsFail ? HttpResponse.error() : HttpResponse.json(api.state)
    }),
    http.post(`${API}/me/chore-resolutions`, async ({ request }) => {
      const body = (await request.json()) as ChoreResolution
      api.posts.push({ key: request.headers.get('Idempotency-Key'), body })
      await api.gate
      const { answer } = api
      if (typeof answer === 'function') return answer()
      if (answer === 'lose') return HttpResponse.error()
      const resolved = resolve(body)
      return answer === 'resolve-and-lose' ? HttpResponse.error() : HttpResponse.json(resolved)
    }),
    http.post(`${API}/me/chore-resolutions/:id/cancellations`, async ({ request, params }) => {
      const id = String(params.id)
      api.undos.push({ id, key: request.headers.get('Idempotency-Key') })
      await api.gate
      const answer = api.undoAnswer
      if (typeof answer === 'function') return answer()
      if (answer === 'too-late') {
        const { outcome: _outcome, ...today } = patch('done')
        return problem(409, 'annulation_trop_tard', { today })
      }
      const resolution = api.resolutions.get(id)
      if (resolution === undefined) return problem(404, 'reglement_introuvable')
      const already = resolution.undone
      if (!already) {
        resolution.undone = true
        api.at = resolution.from
      }
      return HttpResponse.json({ restored: already ? 0 : 1, patch: patch(already ? 'already_done' : 'done') })
    }),
  )
  return api
}

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  server.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
})
afterEach(() => {
  // Démonter avant de rendre les vraies horloges : un délai de la bulle encore armé ne doit pas tomber sur le test suivant.
  cleanup()
  vi.useRealTimers()
  server.resetHandlers()
  onlineManager.setOnline(true)
  localStorage.clear()
  sessionStorage.clear()
})
afterAll(() => server.close())

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** L'accueil ouvert, la salutation dite ; `intro` : la chose a remplacé la salutation (1,5 s plus tard). */
async function opens(stages: Stage[], { reduced, intro = true, overrides }: { reduced?: boolean; intro?: boolean; overrides?: Partial<Today> } = {}) {
  const api = household(stages, overrides)
  const rendu = mountHome({ reduced })
  await waitFor(() => expect(rowText()).not.toBe(''))
  if (intro && !reduced) await wait(1500)
  return { api, user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }), ...rendu }
}

/** Les boutons de la bulle, sous sa phrase (le premier atteint au clavier après elle). */
const bubbleBox = () => bubble().closest<HTMLElement>('.bulle')!
const bubbleButton = (name: string) => within(bubbleBox()).getByRole('button', { name })
const bubbleButtons = () => within(bubbleBox()).queryAllByRole('button').map((button) => button.getAttribute('aria-label') ?? plain(button.textContent))
const fridgeTile = () => plain(screen.getByRole('link', { name: /^Frigo : / }).textContent)
const says = async (text: string, options?: { timeout: number }) => waitFor(() => expect(bubbleText()).toBe(text), options)
const AFTER_RETRIES = 3500

/**
 * Le doigt levé et le focus retiré : le délai d'« Annuler » court. happy-dom tient tout focus pour visible, même celui que l'écran
 * pose après un appui au doigt, qui ne l'est pas dans un navigateur et ne retient pas le délai (le test e2e le vérifie).
 */
async function letGo(user: ReturnType<typeof userEvent.setup>) {
  const undo = bubbleButton('Annuler le jet')
  await user.unhover(undo)
  act(() => undo.blur())
}

describe('la chose à faire', () => {
  it('remplace la salutation au bout de 1,5 s, avec son bouton dans la bulle', async () => {
    await opens(DISCARD_THEN_TAKE_OUT, { intro: false })
    expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    await wait(1300)
    expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    expect(bubbleButtons()).toEqual([])
    await wait(200)
    // L'API la met en premier : une part à jeter passe devant les parts à sortir que la tuile annonce aussi.
    await says('Une part de chili décongelée depuis le 5 novembre : à jeter.')
    expect(bubbleButtons()).toEqual(['Jeté'])
    expect(fridgeTile()).toBe('Frigo : 19 parts, 1 à jeter')
  })

  it('une part périmée au frigo, jamais congelée, se jette aussi', async () => {
    const stale: Chore = { ...OLD_CHILI, origin: 'fridge', due_on: '2026-11-12', taken_out_on: null }
    const { api, user } = await opens([{ chore: stale, fridge: fridge({ state: 'to_discard', to_discard: 1 }) }, DISCARD_ONLY[1]!], { reduced: true })
    expect(bubbleText()).toBe('Une part de chili périmée depuis le 12 novembre : à jeter.')
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    expect(api.posts.map(({ body }) => body)).toEqual([{ kind: 'discard', portion_ids: stale.portion_ids, confirmed_not_eaten: false }])
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
  })

  // La tuile dit encore « 1 à jeter » juste dessous : « Frigo propre. » la contredirait.
  const OLD_CURRY: Chore = { ...OLD_CHILI, dish_id: CURRY, dish_short_name: 'curry', portion_ids: [portion(6)] }
  const TWO_TO_DISCARD: Stage[] = [
    { chore: OLD_CHILI, fridge: fridge({ state: 'to_discard', portions: 18, to_discard: 2 }) },
    { chore: OLD_CURRY, fridge: fridge({ state: 'to_discard', portions: 18, to_discard: 1 }) },
    { chore: null, fridge: fridge({}) },
  ]

  it('« Jeté » quand une autre part reste à jeter : « Merci ! » seul, le frigo n’est pas encore propre', async () => {
    const { user } = await opens(TWO_TO_DISCARD, { reduced: true })
    await user.click(bubbleButton('Jeté'))
    await says('Merci !')
    expect(fridgeTile()).toBe('Frigo : 18 parts, 1 à jeter')
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
  })

  it('« Non » à « Tu l’as mangée ? » quand une autre part reste à jeter : « Merci ! » seul', async () => {
    const asked: Chore = { kind: 'ask_eaten', dish_id: CHILI, dish_short_name: 'chili', portion_ids: [portion(7)], meal: { day: '2026-11-11', meal: 'dinner' }, person_id: SAM_ID, slot_version: 3 }
    const { user } = await opens([{ ...TWO_TO_DISCARD[0]!, chore: asked }, ...TWO_TO_DISCARD.slice(1)], { reduced: true })
    await user.click(bubbleButton('Non'))
    await says('Merci !')
    expect(fridgeTile()).toBe('Frigo : 18 parts, 1 à jeter')
  })

  const LASAGNES = { dish_id: '00000000-0000-4000-8000-0000000000a1', dish_short_name: 'lasagnes', portion_ids: [portion(5)] }
  const ASK_EATEN: Chore = { ...LASAGNES, kind: 'ask_eaten', meal: { day: '2026-11-11', meal: 'dinner' }, person_id: SAM_ID, slot_version: 3 }
  const ASK_FATE: Extract<Chore, { kind: 'ask_fate' }> = {
    ...LASAGNES,
    kind: 'ask_fate',
    meal: { day: '2026-11-12', meal: 'lunch' },
    person_id: SAM_ID,
    portion_version: 2,
    noted: 'nothing_eaten',
    freeze: 'yes',
    freeze_refusal: null,
  }
  const ANSWERED: Stage[] = [{ chore: null, fridge: fridge({}) }]

  it('« Tu l’as mangée ? » se règle dans la bulle : « Non » jette la part, en disant qu’elle n’a pas été mangée, et « Annuler » s’offre', async () => {
    const { api, user } = await opens([{ chore: ASK_EATEN, fridge: fridge({ state: 'to_discard', to_discard: 1 }) }, ...ANSWERED], { reduced: true })
    expect(bubbleText()).toBe('Tu l’as mangée mercredi soir ? Ta part de lasagnes est à jeter.')
    expect(bubbleButtons()).toEqual(['Oui', 'Non'])

    await user.click(bubbleButton('Non'))

    await says('Merci ! Frigo propre.')
    expect(api.posts.map(({ body }) => body)).toEqual([{ kind: 'discard', portion_ids: ASK_EATEN.portion_ids, confirmed_not_eaten: true }])
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
    expect(document.activeElement).toBe(bubble())
    expect(fridgeTile()).toBe('Frigo : 18 parts, 2 plats')
  })

  it('la part d’un repas de Léa, que l’API sert aussi à Sam : la question nomme Léa, elle ne demande pas à Sam s’il l’a mangée', async () => {
    const LEA_ID = '00000000-0000-4000-8000-0000000000a2'
    server.use(
      http.get(`${API}/household`, () =>
        HttpResponse.json({
          id: 'f1',
          name: 'Foyer de Sam et Léa',
          members: [
            { id: SAM_ID, first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 },
            { id: LEA_ID, first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 },
          ],
        }),
      ),
    )
    const leas: Chore = { ...ASK_EATEN, person_id: LEA_ID }
    await opens([{ chore: leas, fridge: fridge({ state: 'to_discard', to_discard: 1 }) }, ...ANSWERED], { reduced: true })
    await says('Léa l’a mangée mercredi soir ? Sa part de lasagnes est à jeter.')
    expect(bubbleButtons()).toEqual(['Oui', 'Non'])
  })

  it('« Tu l’as mangée ? » : « Oui » ouvre le rattrapage de ce repas sur l’accueil, sans rien écrire', async () => {
    const reads: (string | null)[] = []
    server.use(
      http.get(`${API}/me/week`, () => HttpResponse.json(week({ today: '2026-11-13' }))),
      http.get(`${API}/me/catch-up`, ({ request }) => {
        reads.push(new URL(request.url).searchParams.get('for_person_id'))
        const part = { portion_id: portion(5), version: 2, to_discard: true, still_there: true }
        const planned = { ...ASK_EATEN.meal, slot_version: 3, kind: 'planned_portion', other_label: null }
        return HttpResponse.json({ meals: [{ ...planned, dish: { dish_id: LASAGNES.dish_id, short_name: 'lasagnes', image_id: null }, portion: part }] })
      }),
    )
    const { api, user } = await opens([{ chore: ASK_EATEN, fridge: fridge({ state: 'to_discard', to_discard: 1 }) }, ...ANSWERED], { reduced: true })

    await user.click(bubbleButton('Oui'))

    const sheet = await screen.findByRole('dialog', { name: 'Les repas pas notés' })
    expect(plain((await within(sheet).findByRole('heading', { level: 3 })).textContent)).toBe('Mercredi soir : tu avais prévu une part de lasagnes : mangée ?')
    expect(reads).toEqual([SAM_ID])
    expect(api.posts).toEqual([])
  })

  it.each<[string, 'fridge' | 'freezer' | 'trash', string]>([
    ['Au frigo', 'fridge', 'Ta part de lasagnes reste au frigo.'],
    ['Au congélateur', 'freezer', 'Une part au congélateur.'],
    ['À la poubelle', 'trash', 'Merci ! Frigo propre.'],
  ])('« Et ta part ? » se règle dans la bulle : « %s » le dit à l’API, à la version lue de la part, puis la bulle passe à la suite', async (button, fate, phrase) => {
    const fates: { portionId: string; body: unknown; key: string | null }[] = []
    const stages: Stage[] = [{ chore: ASK_FATE, fridge: fridge({}) }, { chore: CHILI_OUT, fridge: fridge({ state: 'to_take_out', to_take_out: 2 }) }]
    const { api, user } = await opens(stages, { reduced: true })
    server.use(
      http.post(`${API}/parts/:portion_id/fates`, async ({ request, params }) => {
        fates.push({ portionId: String(params.portion_id), body: await request.json(), key: request.headers.get('Idempotency-Key') })
        api.at = 1
        return HttpResponse.json({ outcome: 'done', offer: null, week_patch: { days: [], bubble: { kind: 'all_set', next: null, covered_until: null }, fresh: { count: 0, cursor: null } } })
      }),
    )
    expect(bubbleText()).toBe('Et ta part de lasagnes ? Tu n’as rien mangé.')
    expect(bubbleButtons()).toEqual(['Au frigo', 'Au congélateur', 'À la poubelle'])

    await user.click(bubbleButton(button))

    await says(phrase)
    expect(fates).toEqual([{ portionId: portion(5), body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), fate, version: 2 }, key: expect.stringMatching(/^".+"$/) }])
    expect(document.activeElement).toBe(bubble())
    await wait(2300)
    await says('Sors 2 parts de chili pour demain midi.')
    expect(bubbleButtons()).toEqual(['Je les sors'])
  })

  it('« Et ta part ? » : « Au congélateur » reste affiché, éteint avec sa raison, quand la part ne se recongèle pas', async () => {
    const thawed: Chore = { ...ASK_FATE, freeze: 'no', freeze_refusal: 'taken_out' }
    await opens([{ chore: thawed, fridge: fridge({}) }], { reduced: true })
    expect(bubbleButton('Au congélateur')).toBeDisabled()
    expect(within(bubbleBox()).getByText('Elle a déjà été décongelée : elle ne se recongèle pas.')).toBeInTheDocument()
  })

  it('en mouvement réduit, la chose vient tout de suite', async () => {
    await opens(TAKE_OUT_TWICE, { reduced: true })
    expect(bubbleText()).toBe('Sors 2 parts de chili pour demain midi.')
    expect(bubbleButtons()).toEqual(['Je les sors'])
  })

  it('« Je les sors » : la bulle confirme 2,3 s, la tuile se met à jour, puis vient la chose suivante, et la suivante', async () => {
    const { api, user, container } = await opens(TAKE_OUT_TWICE)
    expect(fridgeTile()).toBe('Frigo : 18 parts, 3 à sortir')
    await user.click(bubbleButton('Je les sors'))
    await says('2 parts sorties ! Prêtes pour demain midi.')
    expect(api.posts).toHaveLength(1)
    expect(api.posts[0]!.body).toEqual({ kind: 'take_out', portion_ids: CHILI_OUT.portion_ids, confirmed_not_eaten: false })
    expect(api.posts[0]!.key).toMatch(/^".{1,255}"$/)
    expect(fridgeTile()).toBe('Frigo : 18 parts, 1 à sortir')
    expect(bubbleButtons()).toEqual([])
    // Le bouton touché n'est plus là : le focus va à la bulle, qui annonce la confirmation.
    expect(document.activeElement).toBe(bubble())
    expect(await verifieAxe(container)).toEqual([])

    await wait(2100)
    expect(bubbleText()).toBe('2 parts sorties ! Prêtes pour demain midi.')
    await wait(200)
    await says('Sors une part de curry pour demain soir.')
    expect(document.activeElement).toBe(bubbleButton('Je la sors'))

    await user.click(bubbleButton('Je la sors'))
    await says('Une part sortie ! Prête pour demain soir.')
    expect(fridgeTile()).toBe('Frigo : 18 parts, 2 plats')
    await wait(2300)
    await says('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    expect(api.posts).toHaveLength(2)
    expect(document.activeElement).toBe(bubble())
  })

  it('tapé deux fois, un seul envoi', async () => {
    const { api, user } = await opens(TAKE_OUT_TWICE)
    let release: () => void = () => undefined
    api.gate = new Promise<void>((resolve) => (release = resolve))
    const button = bubbleButton('Je les sors')
    await user.dblClick(button)
    await waitFor(() => expect(api.posts).toHaveLength(1))
    expect(button).toHaveTextContent('…')
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(fridgeTile()).toBe('Frigo : 18 parts, 3 à sortir')
    release()
    await says('2 parts sorties ! Prêtes pour demain midi.')
    expect(api.posts).toHaveLength(1)
  })

  it('la chose déjà réglée par l’autre membre : rien de plus, la bulle passe à la suivante', async () => {
    const { api, user } = await opens(TAKE_OUT_TWICE)
    // Léa a sorti le chili sur son téléphone ; l'écran de Sam ne l'a pas encore relu.
    api.at = 1
    await user.click(bubbleButton('Je les sors'))
    await says('Sors une part de curry pour demain soir.')
    expect(api.posts).toHaveLength(1)
    expect(fridgeTile()).toBe('Frigo : 18 parts, 1 à sortir')
    expect(document.activeElement).toBe(bubbleButton('Je la sors'))
  })

  it('une chose réglée ailleurs disparaît à la relecture suivante de P1', async () => {
    const { api } = await opens(TAKE_OUT_TWICE)
    api.at = 2
    await wait(60_000)
    await says('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    expect(bubbleButtons()).toEqual([])
  })

  it('après « Mangé », la bulle réagit, puis revient à la chose à faire', async () => {
    const { user } = await opens(TAKE_OUT_TWICE)
    server.use(
      http.post(`${API}/me/meal-entries`, () =>
        HttpResponse.json({ entry: null, lines: [], patch: { meal_row: { ...todayState().meal_row, state: 'eaten' }, journey: todayState().journey, streak: todayState().streak, chore: CHILI_OUT, worlds: {}, server_now: '2026-11-13T19:30:00Z', outcome: 'done' } }, { status: 201 }),
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Mangé' }))
    await says('Bien joué ! Encore 52 g de protéines et l’objectif tombe.')
    expect(bubbleButtons()).toEqual([])
    await wait(2300)
    await says('Sors 2 parts de chili pour demain midi.')
  })
})

describe('plus rien à faire', () => {
  const NOTHING_PLANNED: Partial<Today> = {
    meal_row: { state: 'nothing_planned', dish: null, label: null, last_entry: null, other_ate_planned: null },
  }
  const suggest = (suggested_day: string): Partial<Today> => ({
    ...NOTHING_PLANNED,
    worlds: { ...todayState().worlds, week: { state: 'nothing_planned' }, kitchen: { state: 'new_session', highlight: true, suggested_day } },
  })

  it('plus aucun repas prévu ni session en cours : après la dernière chose, la bulle invite à cuisiner', async () => {
    const { user } = await opens(DISCARD_ONLY, { overrides: suggest('2026-11-15') })
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    await letGo(user)
    await wait(6000)
    await says('On cuisine dimanche ? Touche « Cuisiner », ou dis-le-moi.')
    expect(bubbleButtons()).toEqual([])
  })

  it('à l’arrivée, sans chose à faire, l’invitation remplace la salutation ; le jour proposé peut être aujourd’hui', async () => {
    await opens([{ chore: null, fridge: fridge({}) }], { intro: false, overrides: suggest('2026-11-13') })
    expect(bubbleText()).toBe('Bonsoir Sam ! Rien au menu ce soir.')
    await wait(1500)
    await says('On cuisine aujourd’hui ? Touche « Cuisiner », ou dis-le-moi.')
  })

  it('Popote se repose : l’invitation ne propose plus de le lui dire', async () => {
    server.use(
      http.get(`${API}/assistant/limite`, () =>
        HttpResponse.json({ available: false, mode: 'rest', cause: 'day', back_at: '2026-11-14T05:30:00Z', remaining_day_pct: 0, remaining_month_pct: 90, day_back_at: null, month_back_at: null, warn_below_pct: 20 }),
      ),
    )
    await opens([{ chore: null, fridge: fridge({}) }], { intro: false, overrides: suggest('2026-11-13') })
    expect(bubbleText()).toBe('Bonsoir Sam ! Rien au menu ce soir.')
    await wait(1500)
    await says('On cuisine aujourd’hui ? Touche « Cuisiner ».')
  })

  it('une semaine encore prévue : la salutation reste', async () => {
    await opens([{ chore: null, fridge: fridge({}) }], { overrides: NOTHING_PLANNED })
    expect(bubbleText()).toBe('Bonsoir Sam ! Rien au menu ce soir.')
  })
})

describe('les choses à faire du monde Cuisiner (monde Cuisiner, § 14)', () => {
  const SESSION = '00000000-0000-4000-8000-0000000000e1'
  const bubbleLink = (name: string) => within(bubbleBox()).getByRole('link', { name })

  it('une session à ranger depuis plus d’une heure : sa phrase, et « Ranger » ouvre la session, sans rien écrire', async () => {
    const { api, container } = await opens([{ chore: { kind: 'to_store', session_id: SESSION, portions: 10, since: '2026-11-13T16:00:00Z' }, fridge: fridge({}) }])
    await says('À ranger : les 10 barquettes de la session.')
    expect(bubbleLink('Ranger')).toHaveAttribute('href', `/cuisiner/session/${SESSION}`)
    expect(bubbleButtons()).toEqual([])
    expect(api.posts).toEqual([])
    expect(await verifieAxe(container)).toEqual([])
  })

  it('une session en pause depuis plus de 24 heures : sa phrase, et « Reprendre » ouvre la session', async () => {
    await opens([{ chore: { kind: 'paused', session_id: SESSION, since: '2026-11-11T18:00:00Z' }, fridge: fridge({}) }])
    await says('En pause depuis mercredi. On reprend, ou on arrête ?')
    expect(bubbleLink('Reprendre')).toHaveAttribute('href', `/cuisiner/session/${SESSION}`)
  })
})

describe('« Jeté » et son « Annuler »', () => {
  it('« Annuler » remplace « Jeté » et prend le focus ; un appui remet la part : une requête, sa clé, la tuile et la chose d’avant', async () => {
    const { api, user, container } = await opens(DISCARD_THEN_TAKE_OUT)
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    // Une part à jeter simple : la personne n'a pas eu à dire qu'elle ne l'avait pas mangée (c'est « Tu l'as mangée ? »).
    expect(api.posts[0]!.body).toEqual({ kind: 'discard', portion_ids: OLD_CHILI.portion_ids, confirmed_not_eaten: false })
    expect(fridgeTile()).toBe('Frigo : 18 parts, 3 à sortir')
    const undo = bubbleButton('Annuler le jet')
    expect(undo).toHaveTextContent('Annuler')
    expect(document.activeElement).toBe(undo)
    expect(await verifieAxe(container)).toEqual([])

    await user.dblClick(undo)
    await says('C’est annulé.')
    expect(api.undos).toHaveLength(1)
    expect(api.undos[0]!.key).toMatch(/^".{1,255}"$/)
    expect(api.undos[0]!.key).not.toBe(api.posts[0]!.key)
    expect(fridgeTile()).toBe('Frigo : 19 parts, 1 à jeter')
    expect(document.activeElement).toBe(bubbleButton('Jeté'))
    await wait(2300)
    await says('Une part de chili décongelée depuis le 5 novembre : à jeter.')
    expect(document.activeElement).toBe(bubbleButton('Jeté'))
  })

  it('sans appui, au bout de 6 s le bouton disparaît, la bulle passe à la chose suivante, et le focus va sur son bouton', async () => {
    const { api, user } = await opens(DISCARD_THEN_TAKE_OUT)
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    await letGo(user)
    await wait(5800)
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
    await wait(200)
    await says('Sors 2 parts de chili pour demain midi.')
    expect(bubbleButtons()).toEqual(['Je les sors'])
    expect(document.activeElement).toBe(bubbleButton('Je les sors'))
    expect(api.undos).toHaveLength(0)
  })

  it('le délai ne court pas tant que le bouton a le focus du clavier ; parti ailleurs, le focus n’est pas repris', async () => {
    const { user } = await opens(DISCARD_ONLY)
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    await user.unhover(bubbleButton('Annuler le jet'))
    await wait(10_000)
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
    await user.tab()
    const elsewhere = document.activeElement
    expect(elsewhere).not.toBe(bubbleButton('Annuler le jet'))
    await wait(6000)
    await says('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    expect(document.activeElement).toBe(elsewhere)
  })

  it('le délai ne court pas tant que le pointeur est sur le bouton, et reprend là où il en était', async () => {
    const { user } = await opens(DISCARD_ONLY)
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    const undo = bubbleButton('Annuler le jet')
    await letGo(user)
    await wait(4000)
    await user.hover(undo)
    await wait(10_000)
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
    await user.unhover(undo)
    await wait(1800)
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
    await wait(200)
    await says('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    expect(document.activeElement).toBe(bubble())
  })

  it('en mouvement réduit, les 6 s restent', async () => {
    const { user } = await opens(DISCARD_ONLY, { reduced: true })
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    await letGo(user)
    await wait(5800)
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
    await wait(200)
    await says('Bonsoir Sam ! Ce soir, c’est lasagnes.')
  })

  it('un appui parti à la 6e seconde va jusqu’à sa réponse', async () => {
    const { api, user } = await opens(DISCARD_ONLY)
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    const undo = bubbleButton('Annuler le jet')
    await letGo(user)
    await wait(5800)
    let release: () => void = () => undefined
    api.gate = new Promise<void>((resolve) => (release = resolve))
    await user.click(undo)
    await waitFor(() => expect(api.undos).toHaveLength(1))
    await wait(1000)
    expect(undo).toHaveTextContent('…')
    release()
    await says('C’est annulé.')
    expect(fridgeTile()).toBe('Frigo : 19 parts, 1 à jeter')
  })

  it('l’annulation refusée hors des 30 s : « Oups, ça n’a pas marché. » sans bouton, la tuile ne change pas', async () => {
    const { api, user } = await opens(DISCARD_THEN_TAKE_OUT)
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    api.undoAnswer = 'too-late'
    await user.click(bubbleButton('Annuler le jet'))
    await says('Oups, ça n’a pas marché.')
    expect(bubbleButtons()).toEqual([])
    expect(potState()).toBe('inquiet')
    expect(fridgeTile()).toBe('Frigo : 18 parts, 3 à sortir')
    expect(document.activeElement).toBe(bubble())
    expect(api.undos).toHaveLength(1)
    await wait(2300)
    await says('Sors 2 parts de chili pour demain midi.')
  })

  it('l’annulation refusée par une autre erreur du serveur : « Annuler » reste et rejoue la même clé', async () => {
    const { api, user } = await opens(DISCARD_ONLY)
    await user.click(bubbleButton('Jeté'))
    await says('Merci ! Frigo propre.')
    api.undoAnswer = () => problem(500, 'erreur_interne')
    await user.click(bubbleButton('Annuler le jet'))
    await says('Oups, ça n’a pas marché. Réessaie.')
    // Le délai ne reprend pas : l'annulation demandée attend une réponse du serveur, pas la fin des 6 s.
    await wait(10_000)
    expect(bubbleButtons()).toEqual(['Annuler le jet'])
    api.undoAnswer = 'undo'
    await user.click(bubbleButton('Annuler le jet'))
    await says('C’est annulé.')
    expect(api.undos).toHaveLength(2)
    expect(new Set(api.undos.map((undo) => undo.key)).size).toBe(1)
  })
})

describe('la politique de mutation', () => {
  it('hors ligne : la bulle attend, la tuile ne bouge pas ; au retour du réseau, l’écriture part seule, une fois', async () => {
    const { api, user, container } = await opens(TAKE_OUT_TWICE)
    onlineManager.setOnline(false)
    await user.click(bubbleButton('Je les sors'))
    await says('Part dès que le réseau revient. Je le garde d’ici là.')
    expect(bubbleButtons()).toEqual(['Annuler la sortie'])
    expect(document.activeElement).toBe(bubbleButton('Annuler la sortie'))
    expect(fridgeTile()).toBe('Frigo : 18 parts, 3 à sortir')
    expect(api.posts).toHaveLength(0)
    expect(localStorage.length + sessionStorage.length).toBe(0)
    expect(await verifieAxe(container)).toEqual([])

    act(() => onlineManager.setOnline(true))
    await says('2 parts sorties ! Prêtes pour demain midi.')
    expect(api.posts).toHaveLength(1)
    expect(fridgeTile()).toBe('Frigo : 18 parts, 1 à sortir')
  })

  it('« Annuler » hors ligne retire l’écriture en attente, sans délai : rien ne part, la chose retrouve son bouton', async () => {
    const { api, user } = await opens(DISCARD_ONLY)
    onlineManager.setOnline(false)
    await user.click(bubbleButton('Jeté'))
    await says('Part dès que le réseau revient. Je le garde d’ici là.')
    await letGo(user)
    await wait(10_000)
    await user.click(bubbleButton('Annuler le jet'))
    await says('Une part de chili décongelée depuis le 5 novembre : à jeter.')
    expect(document.activeElement).toBe(bubbleButton('Jeté'))
    const reads = api.reads
    act(() => onlineManager.setOnline(true))
    // Le retour du réseau relit P1 : quand elle est relue, une écriture restée en file serait déjà repartie.
    await waitFor(() => expect(api.reads).toBeGreaterThan(reads))
    await wait(50)
    expect(api.posts).toHaveLength(0)
    expect(bubbleText()).toBe('Une part de chili décongelée depuis le 5 novembre : à jeter.')
  })

  it('sans réponse après les reprises : « Je vérifie… », puis P1 montre encore la chose : « Pas sûr que ce soit réglé. » et « Réessayer » rejoue la même clé', async () => {
    const { api, user } = await opens(TAKE_OUT_TWICE)
    api.answer = 'lose'
    await user.click(bubbleButton('Je les sors'))
    await wait(AFTER_RETRIES)
    await says('Pas sûr que ce soit réglé.')
    expect(api.posts).toHaveLength(3)
    expect(bubbleButtons()).toEqual(['Réessayer'])
    expect(potState()).toBe('inquiet')
    expect(screen.queryByText(/marché/)).toBeNull()

    api.answer = 'resolve'
    await user.click(bubbleButton('Réessayer'))
    await says('2 parts sorties ! Prêtes pour demain midi.')
    expect(api.posts).toHaveLength(4)
    expect(new Set(api.posts.map((post) => post.key)).size).toBe(1)
  }, SLOW)

  it('pendant la vérification, la bulle dit « Je vérifie… » et son bouton attend', async () => {
    const { api, user } = await opens(TAKE_OUT_TWICE)
    api.answer = 'lose'
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get(
        `${API}/me/today`,
        async () => {
          await held
          return HttpResponse.json(api.state)
        },
        { once: true },
      ),
    )
    await user.click(bubbleButton('Je les sors'))
    await wait(AFTER_RETRIES)
    await says('Je vérifie…')
    expect(bubbleButton('…')).toHaveAttribute('aria-disabled', 'true')
    expect(potState()).toBe('inquiet')
    release()
    await says('Pas sûr que ce soit réglé.')
  }, SLOW)

  it('la réponse perdue, P1 muette : « Vérifier » relit P1 sans rien envoyer ; la chose n’y est plus, c’est réglé', async () => {
    const { api, user, container } = await opens(DISCARD_THEN_TAKE_OUT)
    api.answer = 'resolve-and-lose'
    api.readsFail = true
    await user.click(bubbleButton('Jeté'))
    await wait(AFTER_RETRIES)
    await says('Pas sûr que ce soit réglé. Je n’arrive pas à joindre la cuisine.')
    expect(bubbleButtons()).toEqual(['Vérifier'])
    expect(await verifieAxe(container)).toEqual([])
    const posts = api.posts.length

    api.readsFail = false
    await user.click(bubbleButton('Vérifier'))
    await says('Merci ! Frigo propre.')
    expect(api.posts).toHaveLength(posts)
    expect(fridgeTile()).toBe('Frigo : 18 parts, 3 à sortir')
    // Sans réponse, pas d'identifiant de règlement : rien à annuler.
    expect(bubbleButtons()).toEqual([])
    await wait(2300)
    await says('Sors 2 parts de chili pour demain midi.')
  }, SLOW)

  it('refus du serveur : « Oups, ça n’a pas marché. Réessaie. », le bouton reste, rien ne change, réappuyer rejoue la même clé', async () => {
    const { api, user } = await opens(TAKE_OUT_TWICE)
    api.answer = () => problem(422, 'requete_invalide')
    await user.click(bubbleButton('Je les sors'))
    await says('Oups, ça n’a pas marché. Réessaie.')
    expect(api.posts).toHaveLength(1)
    expect(bubbleButtons()).toEqual(['Je les sors'])
    expect(document.activeElement).toBe(bubbleButton('Je les sors'))
    expect(potState()).toBe('inquiet')
    expect(fridgeTile()).toBe('Frigo : 18 parts, 3 à sortir')

    api.answer = 'resolve'
    await user.click(bubbleButton('Je les sors'))
    await says('2 parts sorties ! Prêtes pour demain midi.')
    expect(api.posts).toHaveLength(2)
    expect(new Set(api.posts.map((post) => post.key)).size).toBe(1)
    expect(localStorage.length + sessionStorage.length).toBe(0)
  })
})
