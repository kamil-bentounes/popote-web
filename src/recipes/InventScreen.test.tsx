import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { assistantLimitOptions } from '../api/ressources/assistant'
import type { FoodToBuy, ReadyDraft } from '../api/ressources/recipe-drafts'
import { creeRouteur } from '../router'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'
import type { InventionMemory } from './useInvention'

// Inventer une recette (spec du monde Cuisiner, § 8.5) sur le VRAI arbre de routes et le vrai client : seule l'API est simulée.
// Elle note chaque invention et chaque ajustement demandés, et rend chaque brouillon inventé à son adresse.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const WISH = 'Un truc réconfortant avec mes épinards et le jambon'

// Popote répond ; `resting()` la met au repos (P9).
const AVAILABLE = { available: true, mode: 'normal', cause: null, back_at: null, remaining_day_pct: null, remaining_month_pct: null, day_back_at: null, month_back_at: null, warn_below_pct: null }
const resting = () => serveur.use(http.get(`${API}/assistant/limite`, () => HttpResponse.json({ ...AVAILABLE, available: false, mode: 'rest' })))

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/assistant/limite`, () => HttpResponse.json(AVAILABLE)),
  )
})
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const problem = (status: number, code: string, extensions: Record<string, unknown> = {}) =>
  HttpResponse.json(
    { code, title: 'Refus', status, detail: '', ...extensions },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )

const amount = (value: number) => ({ value, low: value, high: value })
const CREAM = { id: 'a2', name: 'crème' }
const GRUYERE = { id: 'a3', name: 'gruyère' }
const SKYR = { id: 'a4', name: 'skyr' }
// Ce qu'il faut acheter, tel que l'invention le dit : l'aliment, et son nom court pour une phrase.
const CREAM_TO_BUY = { ...CREAM, spoken_name: 'la crème' }
const GRUYERE_TO_BUY = { ...GRUYERE, spoken_name: 'le gruyère' }
const POULET = { id: 'a5', name: 'poulet' }

const invented = (id: string, title: string, version = 1): ReadyDraft => ({
  id,
  version,
  source: 'invented',
  state: 'ready',
  title,
  servings: 4,
  servings_origin: 'written',
  ingredients: [
    {
      id: `${id}-i1`,
      text: '400 g d’épinards',
      quantity: 400,
      unit: 'g',
      counted: true,
      state: 'recognized',
      food: { id: 'a1', name: 'épinard' },
    },
    { id: `${id}-i2`, text: '20 cl de crème', quantity: 20, unit: 'cl', counted: true, state: 'recognized', food: CREAM },
    { id: `${id}-i3`, text: '100 g de gruyère', quantity: 100, unit: 'g', counted: true, state: 'recognized', food: GRUYERE },
  ],
  steps: [
    {
      id: `${id}-s1`,
      text: 'Fais tomber les épinards',
      nature: 'hands',
      minutes: 5,
      hands_minutes: null,
      time_origin: 'written',
      appliance_type: null,
      temperature_c: null,
      checks: [],
    },
    {
      id: `${id}-s2`,
      text: 'Enfourne avec la crème',
      nature: 'alone',
      minutes: 25,
      hands_minutes: null,
      time_origin: 'written',
      appliance_type: 'four',
      temperature_c: 200,
      checks: [],
    },
  ],
  values: {
    grams: amount(380),
    kcal: amount(460),
    protein_g: amount(31),
    carb_g: amount(12),
    fat_g: amount(30),
    fiber_g: amount(4),
    salt_g: amount(1.5),
  },
  values_unknown: null,
  questions: [],
  missing: [],
  parts: [],
  without_steps: false,
})

/** « Sans crème » : la crème devient du skyr, dans sa ligne et dans l'étape qui la cite. */
const withoutCream = (draft: ReadyDraft): ReadyDraft => ({
  ...draft,
  version: draft.version + 1,
  ingredients: draft.ingredients.map((line) =>
    line.food?.id === CREAM.id ? { ...line, id: `${line.id}b`, text: '200 g de skyr', quantity: 200, unit: 'g', food: SKYR } : line,
  ),
  steps: draft.steps.map((step) => (step.text.includes('crème') ? { ...step, id: `${step.id}b`, text: 'Enfourne avec le skyr' } : step)),
})

/** Ce que l'API dit d'un ajustement : les lignes réécrites, sous leurs nouveaux identifiants (`withoutCream` garde l'ordre). */
const changesOf = (before: ReadyDraft, after: ReadyDraft) =>
  (['ingredients', 'steps'] as const).flatMap((lines) =>
    after[lines].flatMap((line, index) => {
      const old = before[lines][index]!
      if (old.id === line.id) return []
      return [{ part: lines === 'ingredients' ? 'ingredient' : 'step', change: 'changed', id: line.id, before: old.text, after: line.text }]
    }),
  )

interface Invention {
  id: string
  scope: string
  wish: string
  exclude_titles?: string[]
}

/**
 * Chaque invention rend la réponse suivante de `inventions` (`201`, la crème et le gruyère à acheter, quand il n'en reste plus) et
 * ouvre un brouillon « Gratin n », n à partir de 1 ; chaque ajustement rend la réponse suivante de `adjustments` (`200`, la crème
 * changée en skyr, quand il n'en reste plus).
 */
function fakeApi({
  inventions = [],
  adjustments = [],
  toBuy = [CREAM_TO_BUY, GRUYERE_TO_BUY],
}: { inventions?: (() => Response)[]; adjustments?: (() => Response)[]; toBuy?: FoodToBuy[] } = {}) {
  const invented_: Invention[] = []
  const adjusted: { draft: string; ifMatch: string | null; body: { id: string; phrase: string } }[] = []
  const drafts = new Map<string, ReadyDraft>()
  serveur.use(
    http.post(`${API}/recipe-inventions`, async ({ request }) => {
      const invention = (await request.json()) as Invention
      invented_.push(invention)
      const answer = inventions.shift()
      if (answer !== undefined) return answer()
      if (!drafts.has(invention.id)) drafts.set(invention.id, invented(invention.id, `Gratin ${drafts.size + 1}`))
      return HttpResponse.json({ draft_id: invention.id, to_buy: toBuy, allergy_notice: 'unknown' }, { status: 201 })
    }),
    http.get(`${API}/recipe-drafts/:id`, ({ params }) => {
      const draft = drafts.get(String(params.id))
      return draft === undefined ? problem(404, 'brouillon_introuvable') : HttpResponse.json(draft)
    }),
    http.post(`${API}/recipe-drafts/:id/adjustments`, async ({ request, params }) => {
      const draft = String(params.id)
      adjusted.push({ draft, ifMatch: request.headers.get('If-Match'), body: (await request.json()) as { id: string; phrase: string } })
      const answer = adjustments.shift()
      if (answer !== undefined) return answer()
      const previous = drafts.get(draft)!
      const next = withoutCream(previous)
      drafts.set(draft, next)
      return HttpResponse.json(
        { draft_id: draft, version: next.version, to_buy: [GRUYERE_TO_BUY], allergy_notice: null, changes: changesOf(previous, next) },
        { headers: { ETag: `"v${next.version}"` } },
      )
    }),
  )
  return { inventions: invented_, adjusted, drafts }
}

function mount(address = '/recettes/inventer') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [address] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { routeur, queryClient, user: userEvent.setup(), ...rendu }
}

async function opens() {
  const mounted = mount()
  await screen.findByRole('heading', { level: 1, name: 'Inventer une recette' })
  return mounted
}

const bubble = () => document.querySelector('p.bulle[role="status"]')
const read = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim()
const wishField = () => screen.getByRole('textbox', { name: 'Ton envie' })
const ticket = () => screen.getByRole('article', { name: 'Le récapitulatif' })
const lineOf = (text: string) => within(ticket()).getByText(text).closest('li')!

async function invent(user: ReturnType<typeof userEvent.setup>, wish: string, scope?: string) {
  if (scope !== undefined) await user.click(screen.getByRole('radio', { name: scope }))
  await user.clear(wishField())
  wishField().focus()
  await user.paste(wish)
  await user.click(screen.getByRole('button', { name: 'Inventer' }))
}

/** Invente « Gratin 1 » et attend son récapitulatif. */
async function inventsAGratin() {
  const api = fakeApi()
  const mounted = await opens()
  await invent(mounted.user, WISH)
  await screen.findByRole('article', { name: 'Le récapitulatif' })
  return { api, ...mounted }
}

describe('Inventer une recette (/recettes/inventer)', () => {
  it('demande une envie, avec trois pastilles dont une seule choisie, « Avec mon frigo » d’abord', async () => {
    fakeApi()
    const { container } = await opens()

    expect(read(bubble())).toBe('Une envie ? Dis-moi, je t’invente une recette.')
    const scopes = screen.getAllByRole('radio')
    expect(scopes.map((scope) => scope.closest('label')?.textContent)).toEqual(['Avec mon frigo', '+ 3 courses', 'Libre'])
    expect(screen.getByRole('radio', { name: 'Avec mon frigo' })).toBeChecked()
    expect(wishField()).toBeVisible()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('invente pour l’envie dite et le périmètre choisi, puis ouvre la recette inventée', async () => {
    const api = fakeApi()
    const { user, routeur } = await opens()

    await invent(user, `  ${WISH}\u0007 `, '+ 3 courses')

    await waitFor(() => expect(routeur.state.location.pathname).toMatch(/^\/recettes\/brouillon\//))
    expect(api.inventions).toEqual([{ id: expect.stringMatching(UUID) as string, scope: 'plus3', wish: WISH }])
    expect(routeur.state.location.pathname).toBe(`/recettes/brouillon/${api.inventions[0]!.id}`)
  })

  it.each([
    ['vide', '   ', 'Dis-moi ton envie.'],
    ['trop longue', 'é'.repeat(301), 'Ton envie en 300 caractères au plus.'],
  ])('refuse une envie %s avant tout envoi, et le dit sous le champ', async (_case, wish, said) => {
    const api = fakeApi()
    const { user } = await opens()

    await invent(user, wish)

    expect(screen.getByRole('alert')).toHaveTextContent(said)
    expect(wishField()).toHaveAttribute('aria-invalid', 'true')
    expect(api.inventions).toEqual([])
  })

  it('dit « J’invente… » pendant l’invention, et un second appui ne relance rien', async () => {
    let finish: () => void = () => {}
    const api = fakeApi()
    serveur.use(
      http.post(`${API}/recipe-inventions`, async ({ request }) => {
        api.inventions.push((await request.json()) as Invention)
        await new Promise<void>((resolve) => (finish = resolve))
        const id = api.inventions[0]!.id
        api.drafts.set(id, invented(id, 'Gratin 1'))
        return HttpResponse.json({ draft_id: id, to_buy: [], allergy_notice: null }, { status: 201 })
      }),
    )
    const { user, routeur } = await opens()

    await invent(user, WISH)
    await waitFor(() => expect(read(bubble())).toBe('J’invente…'))
    await user.click(screen.getByRole('button', { name: 'Inventer' }))
    expect(api.inventions).toHaveLength(1)

    finish()
    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/recettes/brouillon/${api.inventions[0]!.id}`))
  })

  it.each([
    [
      () => problem(409, 'invention_non_tenue', { why: 'needs_ingredient', food: GRUYERE }),
      'Avec mon frigo',
      'Je n’y arrive pas avec ton frigo seul : il faut « gruyère ».',
    ],
    [
      () => problem(409, 'invention_non_tenue', { why: 'needs_ingredient', food: GRUYERE }),
      '+ 3 courses',
      'Je n’y arrive pas avec trois courses : il faudrait aussi « gruyère ».',
    ],
    [
      () => problem(409, 'invention_non_tenue', { why: 'allergen', food: GRUYERE }),
      'Libre',
      'Je n’y arrive pas sans risque pour vos allergies : « gruyère » pourrait en contenir.',
    ],
    [
      () => problem(409, 'invention_non_tenue', { why: 'diet', food: POULET }),
      'Libre',
      'Je n’y arrive pas sans viande ni poisson : il faudrait « poulet ».',
    ],
    [
      () => problem(409, 'invention_non_tenue', { why: 'implausible', food: null }),
      'Libre',
      'Je n’ai pas trouvé de recette qui tienne : essaie une autre envie.',
    ],
    [() => problem(422, 'invention_refusee'), 'Libre', 'Je ne peux pas inventer pour cette envie : dis-la autrement.'],
    [() => problem(429, 'quota_cuisiner_epuise'), 'Libre', 'Plus d’invention ce mois-ci : ça repart le 1er.'],
    [() => problem(429, 'limite_assistant'), 'Libre', 'Popote a atteint sa limite du jour : elle repart demain.'],
    [() => problem(429, 'trop_de_requetes'), 'Libre', 'Trop de demandes. Réessaie dans 10 secondes.'],
    [() => problem(503, 'assistant_indisponible'), 'Libre', 'Je n’ai pas réussi à inventer. Réessaie dans un instant.'],
    [() => problem(503, 'pas_encore_possible'), 'Libre', 'Je ne sais pas encore inventer de recette. Choisis plutôt une des tiennes.'],
    [() => HttpResponse.error(), 'Libre', 'Je n’ai pas réussi à inventer. Réessaie dans un instant.'],
  ])('dit en français pourquoi l’invention n’a pas abouti (%#), sans quitter l’écran ni perdre l’envie', async (answer, scope, said) => {
    fakeApi({ inventions: [answer] })
    const { user, routeur } = await opens()

    await invent(user, WISH, scope)

    await waitFor(() => expect(read(bubble())).toBe(said))
    expect(routeur.state.location.pathname).toBe('/recettes/inventer')
    expect(wishField()).toHaveValue(WISH)
  })

  it('après une coupure, redemande la même invention sous le même identifiant : l’API la rend sans réinventer', async () => {
    const api = fakeApi({ inventions: [() => HttpResponse.error()] })
    const { user, routeur } = await opens()

    await invent(user, WISH)
    await waitFor(() => expect(read(bubble())).toBe('Je n’ai pas réussi à inventer. Réessaie dans un instant.'))
    await user.click(screen.getByRole('button', { name: 'Inventer' }))

    await waitFor(() => expect(routeur.state.location.pathname).toMatch(/^\/recettes\/brouillon\//))
    expect(api.inventions[1]!.id).toBe(api.inventions[0]!.id)
  })

  it('« pas encore possible » est un refus : redemander la même envie part sous un nouvel identifiant', async () => {
    const api = fakeApi({ inventions: [() => problem(503, 'pas_encore_possible'), () => HttpResponse.error()] })
    const { user } = await opens()

    await invent(user, WISH)
    await waitFor(() => expect(api.inventions).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Inventer' })).not.toHaveAttribute('aria-disabled'))
    await user.click(screen.getByRole('button', { name: 'Inventer' }))
    await waitFor(() => expect(api.inventions).toHaveLength(2))

    expect(api.inventions[1]!.id).not.toBe(api.inventions[0]!.id)
  })

  it('après un refus, une autre envie, ou un autre périmètre, part sous un nouvel identifiant', async () => {
    const api = fakeApi({
      inventions: [() => problem(409, 'invention_non_tenue', { why: 'implausible', food: null }), () => HttpResponse.error()],
    })
    const { user } = await opens()

    await invent(user, WISH)
    await waitFor(() => expect(api.inventions).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Inventer' })).not.toHaveAttribute('aria-disabled'))
    await user.click(screen.getByRole('button', { name: 'Inventer' }))
    await waitFor(() => expect(api.inventions).toHaveLength(2))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Inventer' })).not.toHaveAttribute('aria-disabled'))
    await invent(user, WISH, 'Libre')
    await waitFor(() => expect(api.inventions).toHaveLength(3))

    expect(new Set(api.inventions.map(({ id }) => id)).size).toBe(3)
  })
})

describe('La recette inventée', () => {
  it('porte « Inventée, jamais testée », dit ce qu’il manque, marque les lignes à acheter et les allergies inconnues', async () => {
    const { container } = await inventsAGratin()

    expect(within(ticket()).getByText('Inventée, jamais testée')).toBeVisible()
    expect(read(bubble())).toBe('Gratin 1. Il te manque la crème et le gruyère.')
    expect(within(lineOf('20 cl de crème')).getByText('à acheter')).toBeVisible()
    expect(within(lineOf('100 g de gruyère')).getByText('à acheter')).toBeVisible()
    expect(within(lineOf('400 g d’épinards')).queryByText('à acheter')).not.toBeInTheDocument()
    expect(screen.getByText('Je ne connais pas tes allergies : cette recette n’en tient pas compte.')).toBeVisible()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('nomme ce qu’il manque par le nom court que l’API dit avec son article, une fois chacun : on compte ce qu’il faut acheter', async () => {
    fakeApi({
      toBuy: [
        { id: 'c1', name: 'Courgette, pulpe et peau, crue', spoken_name: 'la courgette' },
        { id: 'c2', name: 'Tofu fumé, préemballé', spoken_name: 'le tofu fumé' },
        { id: 'c3', name: 'Crème de lait, 30% MG, épaisse, rayon frais', spoken_name: 'la crème de lait' },
        { id: 'c4', name: 'Oeuf, cru', spoken_name: 'des œufs' },
        { id: 'c5', name: 'Président, beurre doux', spoken_name: 'Président' },
        { id: 'c6', name: 'Crème de lait, 15 à 20% MG, légère, épaisse, rayon frais', spoken_name: 'la crème de lait' },
      ],
    })
    const { user } = await opens()
    await invent(user, WISH, 'Libre')
    await screen.findByRole('article', { name: 'Le récapitulatif' })

    expect(read(bubble())).toBe('Gratin 1. Il te manque la courgette, le tofu fumé, la crème de lait, des œufs et Président.')
  })

  it('ajuste en une phrase la version lue : les lignes changées s’éclairent, ce qu’il faut acheter suit', async () => {
    const { api, user } = await inventsAGratin()
    const id = api.inventions[0]!.id

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Sans crème')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))

    await waitFor(() => expect(read(bubble())).toBe('Sans crème : j’ai changé 1 ingrédient et 1 étape.'))
    expect(api.adjusted).toEqual([
      { draft: id, ifMatch: '"v1"', body: { id: expect.stringMatching(UUID) as string, phrase: 'Sans crème' } },
    ])
    expect(within(lineOf('200 g de skyr')).getByText('changée')).toBeInTheDocument()
    expect(within(lineOf('Enfourne avec le skyr')).getByText('changée')).toBeInTheDocument()
    expect(within(lineOf('400 g d’épinards')).queryByText('changée')).not.toBeInTheDocument()
    expect(within(lineOf('200 g de skyr')).queryByText('à acheter')).not.toBeInTheDocument()
    expect(within(lineOf('100 g de gruyère')).getByText('à acheter')).toBeVisible()
    expect(screen.queryByText(/Je ne connais pas tes allergies/)).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Ce que tu changes' })).toHaveValue('')
  })

  it('un ajustement qui renomme et retire le dit : le titre s’éclaire, les lignes retirées sont comptées', async () => {
    const { api, user } = await inventsAGratin()
    const id = api.inventions[0]!.id
    const before = api.drafts.get(id)!
    const after: ReadyDraft = {
      ...before,
      version: 2,
      title: 'Gratin sans crème',
      ingredients: before.ingredients.filter(({ food }) => food?.id !== CREAM.id),
      steps: before.steps.filter(({ text }) => !text.includes('crème')),
    }
    const changes = [
      { part: 'title', before: before.title, after: after.title },
      { part: 'ingredient', change: 'removed', id: `${id}-i2`, before: '20 cl de crème', after: null },
      { part: 'step', change: 'removed', id: `${id}-s2`, before: 'Enfourne avec la crème', after: null },
    ]
    serveur.use(
      http.post(`${API}/recipe-drafts/:id/adjustments`, () => {
        api.drafts.set(id, after)
        return HttpResponse.json(
          { draft_id: id, version: 2, to_buy: [GRUYERE_TO_BUY], allergy_notice: null, changes },
          { headers: { ETag: '"v2"' } },
        )
      }),
    )

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Sans crème')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))

    await waitFor(() => expect(read(bubble())).toBe('Sans crème : j’ai changé le titre et retiré 1 ingrédient et 1 étape.'))
    const title = within(ticket()).getByRole('heading', { level: 1 })
    expect(title).toHaveTextContent('Gratin sans crème')
    expect(within(title).getByText('changé')).toBeInTheDocument()
  })

  it('un ajustement qui ne change rien le dit, sans rien éclairer', async () => {
    const { api, user } = await inventsAGratin()
    const id = api.inventions[0]!.id
    serveur.use(
      http.post(`${API}/recipe-drafts/:id/adjustments`, () =>
        HttpResponse.json(
          { draft_id: id, version: 1, to_buy: [CREAM_TO_BUY, GRUYERE_TO_BUY], allergy_notice: null, changes: [] },
          { headers: { ETag: '"v1"' } },
        ),
      ),
    )

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Plus gourmand')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))

    await waitFor(() => expect(read(bubble())).toBe('Plus gourmand : rien n’a changé, dis-le autrement ?'))
    expect(within(ticket()).queryByText(/^changée?$/)).not.toBeInTheDocument()
  })

  it.each([
    ['vide', '   ', 'Dis-moi ce que tu changes.'],
    ['trop longue', 'é'.repeat(301), 'Ce que tu changes en 300 caractères au plus.'],
  ])('refuse une phrase %s avant tout envoi, et le dit sous le champ', async (_case, phrase, said) => {
    const { api, user } = await inventsAGratin()
    const field = screen.getByRole('textbox', { name: 'Ce que tu changes' })

    field.focus()
    await user.paste(phrase)
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))

    expect(screen.getByRole('alert')).toHaveTextContent(said)
    expect(field).toHaveAttribute('aria-invalid', 'true')
    expect(api.adjusted).toEqual([])
  })

  it('envoie la phrase sans ses caractères de contrôle ni ses blancs en trop, comme l’envie', async () => {
    const { api, user } = await inventsAGratin()

    screen.getByRole('textbox', { name: 'Ce que tu changes' }).focus()
    await user.paste('  Sans\u0007  crème\n')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))

    await waitFor(() => expect(api.adjusted.map(({ body }) => body.phrase)).toEqual(['Sans crème']))
  })

  it.each([
    [
      () => problem(409, 'invention_non_tenue', { why: 'needs_ingredient', food: GRUYERE }),
      'Je n’y arrive pas avec ton frigo seul : il faut « gruyère ».',
    ],
    [
      () => problem(409, 'invention_non_tenue', { why: 'diet', food: POULET }),
      'Je n’y arrive pas sans viande ni poisson : il faudrait « poulet ».',
    ],
    [() => problem(429, 'quota_cuisiner_epuise'), 'Plus d’invention ce mois-ci : ça repart le 1er.'],
    [() => problem(429, 'trop_de_requetes'), 'Trop de demandes. Réessaie dans 10 secondes.'],
    [() => problem(503, 'assistant_indisponible'), 'Je n’ai pas réussi à inventer. Réessaie dans un instant.'],
  ])('un ajustement qui n’aboutit pas le dit (%#) et laisse la recette telle qu’elle était', async (answer, said) => {
    const { api, user } = await inventsAGratin()
    serveur.use(http.post(`${API}/recipe-drafts/:id/adjustments`, answer))

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Sans crème')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))

    await waitFor(() => expect(read(bubble())).toBe(said))
    expect(within(ticket()).getByText('20 cl de crème')).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Ce que tu changes' })).toHaveValue('Sans crème')
    expect(api.drafts.get(api.inventions[0]!.id)!.version).toBe(1)
  })

  it('dit « J’invente… » pendant l’ajustement, et ni un second « Ajuster » ni « Autre idée » ne partent', async () => {
    let finish: () => void = () => {}
    let adjustments = 0
    const { api, user } = await inventsAGratin()
    serveur.use(
      http.post(`${API}/recipe-drafts/:id/adjustments`, async () => {
        adjustments += 1
        await new Promise<void>((resolve) => (finish = resolve))
        return problem(429, 'quota_cuisiner_epuise')
      }),
    )

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Sans crème')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))
    await waitFor(() => expect(read(bubble())).toBe('J’invente…'))
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))
    await user.click(screen.getByRole('button', { name: 'Autre idée' }))
    expect(adjustments).toBe(1)
    expect(api.inventions).toHaveLength(1)

    finish()
    await waitFor(() => expect(read(bubble())).toBe('Plus d’invention ce mois-ci : ça repart le 1er.'))
  })

  it('après une coupure, redonne le même ajustement sous le même identifiant', async () => {
    const { api, user } = await inventsAGratin()
    serveur.use(http.post(`${API}/recipe-drafts/:id/adjustments`, () => HttpResponse.error(), { once: true }))

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Sans crème')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))
    await waitFor(() => expect(read(bubble())).toBe('Je n’ai pas réussi à inventer. Réessaie dans un instant.'))
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))

    await waitFor(() => expect(read(bubble())).toBe('Sans crème : j’ai changé 1 ingrédient et 1 étape.'))
    expect(api.adjusted).toHaveLength(1)
  })

  it('une version que l’autre cuisinier a changée entre-temps (412) se relit, sans rien ajuster', async () => {
    const { api, user } = await inventsAGratin()
    const id = api.inventions[0]!.id
    api.drafts.set(id, invented(id, 'Gratin de Léa', 2))
    serveur.use(http.post(`${API}/recipe-drafts/:id/adjustments`, () => problem(412, 'version_perimee'), { once: true }))

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Sans crème')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))

    await waitFor(() => expect(read(bubble())).toBe('Ça a bougé entre-temps. Voici où on en est.'))
    expect(within(ticket()).getByRole('heading', { level: 1 })).toHaveTextContent('Gratin de Léa')
  })

  it('« Autre idée » invente pour la même envie une autre recette, sans redonner les titres déjà proposés', async () => {
    const { api, user, routeur } = await inventsAGratin()

    await user.click(screen.getByRole('button', { name: 'Autre idée' }))
    await waitFor(() => expect(within(ticket()).getByRole('heading', { level: 1 })).toHaveTextContent('Gratin 2'))
    await user.click(screen.getByRole('button', { name: 'Autre idée' }))
    await waitFor(() => expect(within(ticket()).getByRole('heading', { level: 1 })).toHaveTextContent('Gratin 3'))

    const [first, second, third] = api.inventions
    expect(second).toEqual({ id: expect.stringMatching(UUID) as string, scope: 'fridge', wish: WISH, exclude_titles: ['Gratin 1'] })
    expect(third).toEqual({
      id: expect.stringMatching(UUID) as string,
      scope: 'fridge',
      wish: WISH,
      exclude_titles: ['Gratin 1', 'Gratin 2'],
    })
    expect(new Set([first!.id, second!.id, third!.id]).size).toBe(3)
    expect(routeur.state.location.pathname).toBe(`/recettes/brouillon/${third!.id}`)
    expect(read(bubble())).toBe('Gratin 3. Il te manque la crème et le gruyère.')
  })

  it('ajustée, elle garde son envie : « Autre idée » invente encore pour elle', async () => {
    const { api, user } = await inventsAGratin()

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Sans crème')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))
    await waitFor(() => expect(within(lineOf('200 g de skyr')).getByText('changée')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Autre idée' }))

    await waitFor(() => expect(within(ticket()).getByRole('heading', { level: 1 })).toHaveTextContent('Gratin 2'))
    expect(api.inventions[1]).toEqual({
      id: expect.stringMatching(UUID) as string,
      scope: 'fridge',
      wish: WISH,
      exclude_titles: ['Gratin 1'],
    })
  })

  it('« Autre idée » qui n’aboutit pas le dit et reste sur la recette', async () => {
    const { api, user, routeur } = await inventsAGratin()
    serveur.use(http.post(`${API}/recipe-inventions`, () => problem(429, 'quota_cuisiner_epuise')))

    await user.click(screen.getByRole('button', { name: 'Autre idée' }))

    await waitFor(() => expect(read(bubble())).toBe('Plus d’invention ce mois-ci : ça repart le 1er.'))
    expect(routeur.state.location.pathname).toBe(`/recettes/brouillon/${api.inventions[0]!.id}`)
  })

  it('rouverte par son adresse, elle s’ajuste encore, mais sans envie connue, pas d’« Autre idée »', async () => {
    const api = fakeApi()
    const id = '00000000-0000-4000-8000-0000000000e1'
    api.drafts.set(id, invented(id, 'Gratin de la veille'))
    const { user } = mount(`/recettes/brouillon/${id}`)

    await screen.findByRole('article', { name: 'Le récapitulatif' })
    expect(within(ticket()).getByText('Inventée, jamais testée')).toBeVisible()
    expect(read(bubble())).toBe('Gratin de la veille. Dis-moi ce que tu changes, ou garde-la.')
    expect(screen.queryByRole('button', { name: 'Autre idée' })).not.toBeInTheDocument()
    expect(within(ticket()).queryByText('à acheter')).not.toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: 'Ce que tu changes' }), 'Sans crème')
    await user.click(screen.getByRole('button', { name: 'Ajuster' }))
    await waitFor(() => expect(within(lineOf('100 g de gruyère')).getByText('à acheter')).toBeVisible())
  })

  it('un onglet gardé d’avant le nom parlé des aliments rouvre la recette sans tomber', async () => {
    const api = fakeApi()
    const id = '00000000-0000-4000-8000-0000000000e3'
    api.drafts.set(id, invented(id, 'Gratin d’hier'))
    const { routeur } = mount()
    const before = { request: { scope: 'fridge', wish: WISH, titles: [] }, toBuy: [CREAM], allergiesUnknown: false }

    await routeur.navigate({ to: '/recettes/brouillon/$id', params: { id }, state: { invention: before as unknown as InventionMemory } })

    await screen.findByRole('article', { name: 'Le récapitulatif' })
    expect(read(bubble())).toBe('Gratin d’hier. Dis-moi ce que tu changes, ou garde-la.')
  })

  it('Popote au repos le dit, et « Inventer » ne part pas', async () => {
    resting()
    const api = fakeApi()
    const { user } = await opens()

    await waitFor(() => expect(read(bubble())).toBe('Je me repose. Je n’invente plus pour l’instant : tout le reste de l’appli marche.'))
    expect(wishField()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Inventer' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Inventer' }))
    expect(api.inventions).toEqual([])
  })

  it('Popote qui se met au repos éteint « Ajuster » et « Autre idée » de la recette inventée, et l’écran dit pourquoi', async () => {
    const { api, user, queryClient } = await inventsAGratin()
    resting()
    await queryClient.invalidateQueries({ queryKey: assistantLimitOptions.queryKey })

    const field = screen.getByRole('textbox', { name: 'Ce que tu changes' })
    await waitFor(() => expect(field).toBeDisabled())
    expect(field).toHaveAccessibleDescription('Je me repose\u202f: je n’ajuste plus la recette pour l’instant. Tu peux déjà la garder.')
    expect(screen.getByRole('button', { name: 'Ajuster' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Autre idée' }))
    expect(screen.getByRole('button', { name: 'Autre idée' })).toBeDisabled()
    expect(api.adjusted).toEqual([])
    expect(api.inventions).toHaveLength(1)
  })

  it('une recette lue, et non inventée, ne s’ajuste pas en parlant', async () => {
    const api = fakeApi()
    const id = '00000000-0000-4000-8000-0000000000e2'
    api.drafts.set(id, { ...invented(id, 'Gratin lu'), source: 'text' })
    mount(`/recettes/brouillon/${id}`)

    await screen.findByRole('article', { name: 'Le récapitulatif' })
    expect(screen.queryByText('Inventée, jamais testée')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Ce que tu changes' })).not.toBeInTheDocument()
  })
})
