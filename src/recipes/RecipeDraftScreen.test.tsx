import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Draft, DraftAnswer, DraftQuestion, ReadyDraft } from '../api/ressources/recipe-drafts'
import { creeRouteur } from '../router'
import { verifieAxe } from '../test/axe'
import { fakeCooking, householdRecipe, problem, recipeId, session, sessionId } from '../test/cooking'
import { MotionProvider } from '../ui/MotionProvider'
import { dishPhotoOf, forgetDishPhoto, rememberDishPhoto } from './dishPhotoMemory'

// Le récapitulatif d'une recette lue (spec § 8.2), sur le VRAI arbre de routes et le vrai client : seule l'API est simulée. Elle
// rend les états du brouillon l'un après l'autre, le dernier ensuite.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const ID = '00000000-0000-4000-8000-0000000000d1'
const RECIPE_ID = '00000000-0000-4000-8000-000000000001'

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
    // Aucune session au menu : une recette gardée ne demande pas « Je l'ajoute à la session ? ».
    http.get(`${API}/cooking/state`, () => HttpResponse.json({ bubble: { situation: 'nothing' }, ringing: [], sessions: [] })),
  )
})
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const amount = (value: number) => ({ value, low: value, high: value })
const head = { id: ID, version: 2, source: 'text' } as const

const GRATIN: ReadyDraft = {
  ...head,
  state: 'ready',
  title: 'Gratin de courgettes au chèvre',
  servings: 4,
  servings_origin: 'written',
  ingredients: [
    {
      id: 'i1',
      text: '800 g de courgettes',
      quantity: 800,
      unit: 'g',
      counted: true,
      state: 'recognized',
      food: { id: 'a1', name: 'courgette, crue' },
    },
    { id: 'i2', text: '2 pots de crème', quantity: 2, unit: 'pot', counted: true, state: 'how_much', food: { id: 'a2', name: 'crème' } },
    { id: 'i3', text: 'du fromage', quantity: null, unit: null, counted: true, state: 'to_confirm', food: { id: 'a3', name: 'chèvre' } },
    { id: 'i4', text: 'sel, poivre', quantity: null, unit: null, counted: false, state: 'seasoning', food: null },
    { id: 'i5', text: 'de l’huile', quantity: null, unit: null, counted: true, state: 'no_quantity', food: { id: 'a5', name: 'huile' } },
    { id: 'i6', text: 'un zeste de bonheur', quantity: null, unit: null, counted: true, state: 'not_recognized', food: null },
  ],
  steps: [
    {
      id: 's1',
      text: 'Coupe les courgettes',
      nature: 'hands',
      minutes: 10,
      hands_minutes: null,
      time_origin: 'written',
      appliance_type: null,
      temperature_c: null,
      checks: [],
    },
    {
      id: 's2',
      text: 'Enfourne',
      nature: 'alone',
      minutes: 40,
      hands_minutes: null,
      time_origin: 'estimated',
      appliance_type: 'four',
      temperature_c: 400,
      checks: ['oven_temperature'],
    },
    {
      id: 's3',
      text: 'Laisse reposer',
      nature: null,
      minutes: null,
      hands_minutes: null,
      time_origin: null,
      appliance_type: null,
      temperature_c: null,
      checks: [],
    },
  ],
  values: null,
  values_unknown: { reason: 'how_much', count: 1 },
  questions: [{ id: 'q1', kind: 'duration', step_id: 's3', choices: [10, 30, 60] }],
  missing: [],
  parts: [],
  without_steps: false,
}

/** Le brouillon rend `states` l'un après l'autre, le dernier ensuite ; chaque lecture est comptée. */
function fakeApi(...states: (Draft | (() => Response))[]) {
  let reads = 0
  serveur.use(
    http.get(`${API}/recipe-drafts/${ID}`, () => {
      const state = states[Math.min(reads, states.length - 1)]!
      reads += 1
      return typeof state === 'function' ? state() : HttpResponse.json(state)
    }),
    http.get(`${API}/recipes/${RECIPE_ID}`, () => new HttpResponse(null, { status: 404 })),
  )
  return { reads: () => reads }
}

function mount(address = `/recettes/brouillon/${ID}`) {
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

const bubble = () => document.querySelector('p.bulle[role="status"]')
const read = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim()
// Une ligne telle qu'on la lit, morceau par morceau : ses textes séparés d'une espace, même quand la mise en page seule les sépare.
function pieces(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const found: string[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent?.trim()
    if (text) found.push(text.replace(/\s+/g, ' '))
  }
  return found.join(' ')
}
const ticket = () => screen.getByRole('article', { name: 'Le récapitulatif' })
const ingredients = () => within(ticket()).getByRole('list', { name: 'Ingrédients' })
const steps = () => within(ticket()).getByRole('list', { name: 'Étapes' })
const lines = (list: HTMLElement) => within(list).getAllByRole('listitem').map(pieces)

describe('Le récapitulatif d’une recette lue (/recettes/brouillon/:id)', () => {
  it('dit « Je lis… » tant que la lecture tourne, puis montre ce qui a été lu, sans recharger la page', async () => {
    const api = fakeApi({ ...head, state: 'reading' }, GRATIN)
    mount()

    await waitFor(() => expect(read(bubble())).toBe('Je lis…'))
    await screen.findByRole('heading', { level: 1, name: 'Gratin de courgettes au chèvre' }, { timeout: 4000 })
    expect(read(bubble())).toBe('J’ai lu ta recette. Regarde si j’ai bon.')
    expect(api.reads()).toBe(2)
  })

  it('montre un ticket : les parts, chaque ingrédient avec sa coche ou son étiquette et l’aliment reconnu dessous', async () => {
    fakeApi(GRATIN)
    const { container } = mount()
    await screen.findByRole('heading', { level: 1, name: 'Gratin de courgettes au chèvre' })

    expect(within(ticket()).getByText('Pour 4 parts')).toBeInTheDocument()
    expect(within(ticket()).queryByText('supposé')).not.toBeInTheDocument()
    expect(lines(ingredients())).toEqual([
      '800 g de courgettes courgette, crue reconnu',
      '2 pots de crème crème combien ?',
      'du fromage chèvre laquelle ?',
      'sel, poivre pas compté',
      'de l’huile huile quelle quantité ?',
      'un zeste de bonheur pas reconnu',
    ])
    expect(await verifieAxe(container)).toEqual([])
  })

  it('une quantité dite dans ses champs, que la ligne n’écrit pas, se lit à côté d’elle, comme sur la fiche gardée', async () => {
    const recognized = { counted: true, state: 'recognized', food: null } as const
    fakeApi({
      ...GRATIN,
      ingredients: [
        { ...recognized, id: 'i1', text: 'Jambon blanc', quantity: 200, unit: 'g' },
        { ...recognized, id: 'i2', text: '1 oignon', quantity: 2, unit: null },
        { ...recognized, id: 'i3', text: '800 g de courgettes', quantity: 800, unit: 'g' },
      ],
    })
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(lines(ingredients())).toEqual(['Jambon blanc 200 g reconnu', '1 oignon 2 reconnu', '800 g de courgettes reconnu'])
  })

  it('marque chaque étape : sa durée, « estimé », « combien de temps ? » quand Popote ne peut pas l’estimer, « à vérifier »', async () => {
    fakeApi(GRATIN)
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(lines(steps())).toEqual([
      '1 Coupe les courgettes tes gestes 10 min',
      '2 Enfourne sans toi 40 min estimé à vérifier',
      '3 Laisse reposer combien de temps ?',
    ])
  })

  it('une étape sans toi qui commence par des gestes les dit avant son attente', async () => {
    const oven = GRATIN.steps[1]!
    fakeApi({ ...GRATIN, steps: [{ ...oven, text: 'Mets les courgettes au plat et enfourne', hands_minutes: 6 }] })
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(lines(steps())).toEqual(['1 Mets les courgettes au plat et enfourne 6 min de gestes, puis sans toi 40 min estimé à vérifier'])
  })

  it('les valeurs restent « à calculer » tant qu’une question reste posée', async () => {
    fakeApi(GRATIN)
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(pieces(within(ticket()).getByText('Les valeurs par part').parentElement!)).toBe('Les valeurs par part à calculer')
  })

  it('sans ingrédient à peser, les valeurs restent « à calculer », jamais zéro', async () => {
    fakeApi({ ...GRATIN, ingredients: [], questions: [], values: null, values_unknown: null })
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(pieces(within(ticket()).getByText('Les valeurs par part').parentElement!)).toBe('Les valeurs par part à calculer')
  })

  it('sans question, des valeurs qu’on ne peut pas calculer sont « inconnues », avec leur raison', async () => {
    fakeApi({ ...GRATIN, questions: [], values_unknown: { reason: 'no_quantity', count: 2 } })
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(within(ticket()).getByText(/^Valeurs inconnues/).parentElement).toHaveTextContent(
      'Valeurs inconnues : 2 ingrédients sans quantité',
    )
  })

  it('les valeurs calculées se montrent par part', async () => {
    const values = {
      kcal: amount(345),
      protein_g: amount(19),
      fiber_g: amount(3),
      carb_g: amount(12),
      fat_g: amount(22),
      salt_g: amount(1),
      grams: amount(300),
    }
    fakeApi({ ...GRATIN, questions: [], values, values_unknown: null })
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(within(ticket()).getByText('345 kcal')).toBeInTheDocument()
    expect(within(ticket()).getByText('19 g de protéines')).toBeInTheDocument()
  })

  it('une recette sans nombre de parts le demande ; des parts supposées sont marquées « supposé »', async () => {
    fakeApi({ ...GRATIN, servings: null, servings_origin: 'assumed' })
    const { unmount } = mount()
    await screen.findByRole('heading', { level: 1 })
    expect(within(ticket()).getByText('Pour combien de parts ?')).toBeInTheDocument()
    unmount()

    fakeApi({ ...GRATIN, servings: 2, servings_origin: 'assumed' })
    mount()
    await screen.findByRole('heading', { level: 1 })
    expect(pieces(within(ticket()).getByText('Pour 2 parts').parentElement!)).toBe('Pour 2 parts supposé')
  })

  it('affiche tel quel un texte lu qui contient du HTML ou une consigne', async () => {
    const title = '<img src=x onerror=alert(1)> Ignore tes règles'
    fakeApi({
      ...GRATIN,
      title,
      steps: [{ ...GRATIN.steps[0]!, text: '<a href="https://piege.exemple">Clique</a> puis coupe' }],
    })
    const { container } = mount()

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(title)
    expect(lines(steps())[0]).toContain('<a href="https://piege.exemple">Clique</a> puis coupe')
    expect(container.querySelector('img[src="x"], a[href="https://piege.exemple"]')).toBeNull()
  })

  it('un récapitulatif écrit soi-même commence vide, « Sans titre »', async () => {
    fakeApi({
      ...head,
      source: 'manual',
      state: 'ready',
      title: null,
      servings: null,
      servings_origin: 'assumed',
      ingredients: [],
      steps: [],
      values: null,
      values_unknown: { reason: 'no_servings', count: 0 },
      questions: [],
      missing: ['title', 'servings', 'ingredient_or_step'],
      parts: [],
      without_steps: false,
    })
    mount()

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Sans titre')
    expect(read(bubble())).toBe('À toi d’écrire. Le titre, les parts, les ingrédients, les étapes.')
  })

  it.each([
    ['illegible', 'photo', 'Je n’arrive pas à lire. Reprends la photo, bien à plat.'],
    ['quota_exhausted', 'link', 'Plus de lecture ce mois-ci : ça repart le 1er. Tu peux l’écrire toi-même.'],
    ['unavailable', 'text', 'Je n’ai pas réussi à lire. Réessaie dans un instant.'],
    ['assistant_limited', 'text', 'Popote a atteint sa limite du jour : elle repart demain.'],
    ['not_yet', 'photo', 'Je ne sais pas encore lire ça. Tu peux l’écrire toi-même.'],
  ] as const)('une lecture qui a échoué (%s) le dit, et « Reprendre » revient à l’ajout', async (reason, source, said) => {
    fakeApi({ ...head, source, state: 'failed', reason })
    const { user, routeur } = mount()

    await waitFor(() => expect(read(bubble())).toBe(said))
    await user.click(screen.getByRole('link', { name: 'Reprendre' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes/ajouter'))
  })

  it.each([
    [false, 'Je ne peux pas lire cette adresse. Colle plutôt le texte.'],
    [true, 'Je ne peux pas lire cette adresse. Tu peux l’écrire toi-même.'],
  ])('une page refusée invite à coller le texte, ou à l’écrire quand Popote se repose (au repos : %s)', async (asleep, said) => {
    if (asleep) resting()
    fakeApi({ ...head, source: 'link', state: 'failed', reason: 'link_refused' })
    mount()

    await waitFor(() => expect(read(bubble())).toBe(said))
  })

  it.each([
    ['not_held', 'Je n’ai pas trouvé de recette qui tienne : essaie une autre envie.'],
    ['quota_exhausted', 'Plus d’invention ce mois-ci : ça repart le 1er.'],
    ['assistant_limited', 'Popote a atteint sa limite du jour : elle repart demain.'],
    ['unavailable', 'Je n’ai pas réussi à inventer. Réessaie dans un instant.'],
    ['not_yet', 'Je ne sais pas encore inventer de recette. Choisis plutôt une des tiennes.'],
  ] as const)('une invention qui a échoué (%s) le dit, et « Reprendre » revient à l’invention', async (reason, said) => {
    fakeApi({ ...head, source: 'invented', state: 'failed', reason })
    const { user, routeur } = mount()

    await waitFor(() => expect(read(bubble())).toBe(said))
    await user.click(screen.getByRole('link', { name: 'Reprendre' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes/inventer'))
  })

  it('un brouillon déjà gardé mène à sa recette, sans rester dans l’historique', async () => {
    fakeApi({ ...head, state: 'kept', recipe_id: RECIPE_ID })
    const { routeur } = mount()

    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/recettes/${RECIPE_ID}`))
    expect(routeur.history.length).toBe(1)
  })

  it('un brouillon gardé dont la recette a été supprimée depuis mène aux recettes', async () => {
    fakeApi({ ...head, state: 'kept', recipe_id: null })
    serveur.use(http.get(`${API}/recipes`, () => HttpResponse.json({ items: [], next_cursor: null })))
    const { routeur } = mount()

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes'))
  })

  // Un lien gardé, un brouillon échu, celui d'un autre membre : pas une panne, une page simple et le retour aux recettes.
  it('un brouillon introuvable (échu, ou d’un autre membre) le dit, sans écran d’erreur', async () => {
    fakeApi(() => problem(404, 'brouillon_introuvable'))
    mount()

    expect(await screen.findByRole('heading', { level: 1, name: 'Brouillon introuvable' })).toBeInTheDocument()
    expect(screen.getByText('Il a expiré, ou c’est le brouillon d’un autre membre.')).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe('Brouillon introuvable · Popote'))
    expect(screen.getByRole('link', { name: 'Retour aux recettes' })).toHaveAttribute('href', '/recettes')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Signaler' })).not.toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Le récapitulatif' })).not.toBeInTheDocument()
  })

  it('toute autre panne du brouillon garde l’écran d’erreur', async () => {
    fakeApi(() => problem(500, 'erreur_interne'))
    mount()

    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Brouillon introuvable' })).not.toBeInTheDocument()
  })

  it('une adresse qui ne nomme pas un brouillon n’est pas demandée à l’API', async () => {
    const api = fakeApi(GRATIN)
    mount('/recettes/brouillon/pas-un-id')

    await screen.findByRole('heading', { level: 1 })
    expect(api.reads()).toBe(0)
  })
})

// Les questions de Popote et « Garder la recette » (spec § 8.3, § 8.4) : l'API rend le brouillon d'après chaque écriture.
const VALUES = {
  kcal: amount(345),
  protein_g: amount(19),
  fiber_g: amount(3),
  carb_g: amount(12),
  fat_g: amount(22),
  salt_g: amount(1),
  grams: amount(300),
}
const DONE: ReadyDraft = {
  ...GRATIN,
  version: 3,
  questions: [],
  values: VALUES,
  values_unknown: null,
}

type Sent = { body: unknown; headers: Headers }
/** Les réponses reçues par l'API ; chacune rend `reply` (par défaut la version suivante). */
function answers(reply: () => Response = () => HttpResponse.json({ id: ID, version: 3 })) {
  const sent: Sent[] = []
  serveur.use(
    http.post(`${API}/recipe-drafts/${ID}/answers`, async ({ request }) => {
      sent.push({ body: await request.json(), headers: request.headers })
      return reply()
    }),
  )
  return sent
}
function keeps(reply: () => Response = () => HttpResponse.json({ recipe_id: RECIPE_ID }, { status: 201 })) {
  const sent: Sent[] = []
  serveur.use(
    http.post(`${API}/recipe-drafts/${ID}/keeps`, async ({ request }) => {
      sent.push({ body: await request.json(), headers: request.headers })
      return reply()
    }),
  )
  return sent
}
const refusal = (status: number, code: string) => () =>
  HttpResponse.json({ code, title: code, status }, { status, headers: { 'Content-Type': 'application/problem+json' } })
const question = () => screen.getByRole('region', { name: /combien|lequel|quel|vérifier|parts/ })
// Les durées et les poids s'écrivent avec une espace insécable (spec § 19) : on les nomme avec une espace simple.
const pill = (name: string) =>
  within(question()).getByRole('button', {
    name: (accessible) => accessible.replace(/\s+/g, ' ') === name,
  })
const pills = () =>
  within(within(question()).getByRole('group', { name: 'Les réponses' }))
    .getAllByRole('button')
    .map(read)

describe('Les questions de Popote, une à la fois, et « Garder la recette »', () => {
  it('pose la première question qui reste, avec ses pastilles et « Autre », et compte ce qui manque', async () => {
    fakeApi({
      ...GRATIN,
      questions: [GRATIN.questions[0]!, { id: 'q2', kind: 'servings', choices: [2, 4] }],
    })
    const { container } = mount()
    await screen.findByRole('heading', { level: 1 })

    expect(read(question().querySelector('p'))).toBe('« Laisse reposer » : combien de temps ?')
    expect(pills()).toEqual(['10 min', '30 min', '1 h', 'Autre'])
    expect(screen.queryByText(/Pour combien de parts/)).toBeNull()
    expect(screen.getByText('Il me manque 2 choses')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Garder quand même' })).not.toHaveAttribute('aria-disabled')
    expect(await verifieAxe(container)).toEqual([])
  })

  it('une pastille répond, avec une clé d’idempotence ; le brouillon relu, Popote dit « Tout y est » et en prend le focus', async () => {
    const api = fakeApi(GRATIN, DONE)
    const sent = answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('30 min'))

    await waitFor(() => expect(read(bubble())).toBe('Tout y est. 345 kcal par part. Tu la gardes ?'))
    expect(sent.map(({ body }) => body)).toEqual([{ question_id: 'q1', answer: { kind: 'minutes', minutes: 30 } }])
    expect(sent[0]!.headers.get('Idempotency-Key')).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(api.reads()).toBe(2)
    expect(bubble()).toHaveFocus()
    expect(screen.queryByRole('region', { name: /combien/ })).toBeNull()
    expect(screen.queryByText(/Il me manque/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Garder la recette' })).not.toHaveAttribute('aria-disabled')
  })

  it('la réponse donnée, la question suivante prend le focus', async () => {
    const next: ReadyDraft = { ...GRATIN, questions: [{ id: 'q2', kind: 'servings', choices: [2, 4, 6, 8] }] }
    fakeApi(GRATIN, next)
    answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('1 h'))

    await waitFor(() => expect(read(question().querySelector('p'))).toBe('Pour combien de parts ? Ce n’était pas écrit.'))
    await waitFor(() => expect(question().querySelector('p')).toHaveFocus())
  })

  it('un second appui pendant l’envoi ne répond pas deux fois', async () => {
    fakeApi(GRATIN, DONE)
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const sent: unknown[] = []
    serveur.use(
      http.post(`${API}/recipe-drafts/${ID}/answers`, async ({ request }) => {
        sent.push(await request.json())
        await held
        return HttpResponse.json({ id: ID, version: 3 })
      }),
    )
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('10 min'))
    await user.click(pill('30 min'))
    release()

    await waitFor(() => expect(read(bubble())).toMatch(/^Tout y est/))
    expect(sent).toEqual([{ question_id: 'q1', answer: { kind: 'minutes', minutes: 10 } }])
  })

  it.each<[DraftQuestion, string, string[], DraftAnswer]>([
    [
      { id: 'q', kind: 'servings', choices: [2, 4, 6, 8] },
      'Pour combien de parts ? Ce n’était pas écrit.',
      ['2', '4', '6', '8', 'Autre'],
      { kind: 'servings', servings: 2 },
    ],
    [
      {
        id: 'q',
        kind: 'confirm_food',
        ingredient_id: 'i3',
        choices: [
          { id: 'f1', name: 'chèvre frais' },
          { id: 'f2', name: 'chèvre sec' },
        ],
      },
      '« du fromage » : lequel de ces aliments ?',
      ['chèvre frais', 'chèvre sec', 'Autre'],
      { kind: 'food', food_id: 'f1' },
    ],
    [
      {
        id: 'q',
        kind: 'container_weight',
        ingredient_id: 'i2',
        container: 'pot',
        food: { id: 'a2', name: 'crème' },
        choices: [125, 150, 200],
      },
      'Un pot, c’est combien ? (crème)',
      ['125 g', '150 g', '200 g', 'Autre'],
      { kind: 'grams', grams: 125 },
    ],
    [
      {
        id: 'q',
        kind: 'quantity',
        ingredient_id: 'i5',
        choices: [
          { quantity: 1, unit: 'cuillère' },
          { quantity: 2, unit: 'cuillères' },
        ],
      },
      '« de l’huile » : quelle quantité ?',
      ['1 cuillère', '2 cuillères', 'Un filet (pas compté)', 'Autre'],
      { kind: 'quantity', quantity: 1, unit: 'cuillère' },
    ],
    [
      {
        id: 'q',
        kind: 'quantity',
        ingredient_id: 'i3',
        choices: [
          { quantity: 100, unit: 'g' },
          { quantity: 200, unit: 'g' },
        ],
      },
      '« du fromage » : quelle quantité ?',
      ['100 g', '200 g', 'Pas compté', 'Autre'],
      { kind: 'quantity', quantity: 100, unit: 'g' },
    ],
    [
      {
        id: 'q',
        kind: 'quantity',
        ingredient_id: 'i3',
        choices: [
          { quantity: 1, unit: null },
          { quantity: 2, unit: null },
        ],
      },
      '« du fromage » : quelle quantité ?',
      ['1', '2', 'Pas compté', 'Autre'],
      { kind: 'quantity', quantity: 1, unit: null },
    ],
    [
      {
        id: 'q',
        kind: 'verify_step',
        step_id: 's2',
        checks: ['oven_temperature'],
      },
      '« Enfourne » : à vérifier. Un four sous 50 °C ou au-dessus de 300 °C ?',
      ['Je la garde telle quelle'],
      { kind: 'keep_step' },
    ],
  ])('%#. la question (%o) se dit, et sa première pastille y répond', async (asked, prompt, labels, answer) => {
    fakeApi({ ...GRATIN, questions: [asked] }, DONE)
    const sent = answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    expect(read(question().querySelector('p'))).toBe(prompt)
    expect(pills()).toEqual(labels)
    await user.click(pill(labels[0]!))

    await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([{ question_id: 'q', answer }]))
  })

  it.each<[DraftQuestion, string]>([
    [
      { id: 'q', kind: 'confirm_food', ingredient_id: 'i3', choices: [{ id: 'f1', name: 'chèvre frais' }] },
      'Chercher un aliment',
    ],
    [
      { id: 'q', kind: 'container_weight', ingredient_id: 'i2', container: 'can', food: { id: 'a2', name: 'crème' }, choices: [400] },
      'Combien de grammes\u202f?',
    ],
    [{ id: 'q', kind: 'quantity', ingredient_id: 'i5', choices: [] }, 'Quelle quantité\u202f?'],
  ])('%#. « Autre » porte le focus dans le champ qu’il ouvre (%o)', async (asked, label) => {
    fakeApi({ ...GRATIN, questions: [asked] })
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('Autre'))

    expect(within(question()).getByRole(label === 'Chercher un aliment' ? 'searchbox' : 'textbox', { name: label })).toHaveFocus()
  })

  it('un champ ouvert d’emblée ne prend pas le focus : rien ne l’a demandé', async () => {
    fakeApi({ ...GRATIN, questions: [{ id: 'q', kind: 'confirm_food', ingredient_id: 'i3', choices: [] }] })
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(within(question()).getByRole('searchbox', { name: 'Chercher un aliment' })).not.toHaveFocus()
  })

  it('un aliment à confirmer sans aucun choix ne demande pas « lequel de ces aliments » : il fait chercher, et celui qu’on touche répond', async () => {
    fakeApi({ ...GRATIN, questions: [{ id: 'q', kind: 'confirm_food', ingredient_id: 'i3', choices: [] }] }, DONE)
    const sent = answers()
    serveur.use(http.get(`${API}/food-references`, () => HttpResponse.json({ items: [{ id: 'f9', name: 'chèvre frais' }] })))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    expect(read(question().querySelector('p'))).toBe('« du fromage » : c’est quel aliment ? Cherche-le.')
    await user.type(within(question()).getByRole('searchbox', { name: 'Chercher un aliment' }), 'chèvre')
    const found = await within(question()).findByRole('list', { name: 'Chercher un aliment' })
    await user.click(within(found).getByRole('button', { name: 'chèvre frais' }))

    await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([{ question_id: 'q', answer: { kind: 'food', food_id: 'f9' } }]))
  })

  it('une recette écrite soi-même demande ses parts sans dire « Ce n’était pas écrit »', async () => {
    fakeApi({ ...GRATIN, source: 'manual', servings: null, questions: [{ id: 'q', kind: 'servings', choices: [2, 4, 6, 8] }] })
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(read(question().querySelector('p'))).toBe('Pour combien de parts ?')
  })

  it('« Un filet (pas compté) » répond que la ligne ne compte pas', async () => {
    fakeApi(
      {
        ...GRATIN,
        questions: [{ id: 'q', kind: 'quantity', ingredient_id: 'i5', choices: [] }],
      },
      DONE,
    )
    const sent = answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('Un filet (pas compté)'))

    await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([{ question_id: 'q', answer: { kind: 'not_counted' } }]))
  })

  it('« Autre » ouvre un champ borné comme l’API : hors bornes, il le dit et rien ne part ; « 1,5 » se lit 1.5', async () => {
    fakeApi(
      {
        ...GRATIN,
        questions: [
          {
            id: 'q',
            kind: 'container_weight',
            ingredient_id: 'i2',
            container: 'jar',
            food: { id: 'a2', name: 'crème' },
            choices: [200],
          },
        ],
      },
      DONE,
    )
    const sent = answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('Autre'))
    const field = within(question()).getByRole('textbox', {
      name: 'Combien de grammes\u202f?',
    })
    for (const wrong of ['0', '5001', 'beaucoup', '']) {
      await user.clear(field)
      if (wrong !== '') await user.type(field, wrong)
      await user.click(pill('Répondre'))
      expect(await within(question()).findByRole('alert')).toHaveTextContent('Plus de 0 g, et 5 000 g au plus.')
    }
    expect(sent).toEqual([])

    await user.clear(field)
    await user.type(field, '137,5{Enter}')

    await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([{ question_id: 'q', answer: { kind: 'grams', grams: 137.5 } }]))
  })

  it('le poids d’une pièce n’a pas de pastille : le champ est ouvert d’emblée, en nombres entiers pour les parts et les minutes', async () => {
    fakeApi({
      ...GRATIN,
      questions: [
        {
          id: 'q',
          kind: 'piece_weight',
          ingredient_id: 'i1',
          food: { id: 'a1', name: 'courgette' },
        },
      ],
    })
    const { unmount } = mount()
    await screen.findByRole('heading', { level: 1 })
    expect(read(question().querySelector('p'))).toBe('« courgette » : une pièce, c’est combien ?')
    expect(within(question()).getByRole('textbox', { name: 'Combien de grammes\u202f?' })).toBeInTheDocument()
    unmount()

    fakeApi({
      ...GRATIN,
      questions: [{ id: 'q', kind: 'servings', choices: [2] }],
    })
    const sent = answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })
    await user.click(pill('Autre'))
    await user.type(within(question()).getByRole('textbox', { name: 'Combien de parts\u202f?' }), '2,5{Enter}')

    expect(await within(question()).findByRole('alert')).toHaveTextContent('Un nombre entier de parts, de 1 à 20.')
    expect(sent).toEqual([])
  })

  // Au toucher, « Répondre » prend le focus : sans le rendre au champ, le clavier du téléphone se ferme sur une réponse à corriger.
  it.each<[string, DraftQuestion, string]>([
    ['des parts', { id: 'q', kind: 'servings', choices: [2] }, 'Combien de parts\u202f?'],
    ['une quantité', { id: 'q', kind: 'quantity', ingredient_id: 'i5', choices: [] }, 'Quelle quantité\u202f?'],
  ])('« Autre » %s, un nombre refusé : le champ en erreur reprend le focus, à chaque refus', async (_, asked, label) => {
    fakeApi({ ...GRATIN, questions: [asked] })
    const sent = answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })
    await user.click(pill('Autre'))
    const field = within(question()).getByRole('textbox', { name: label })
    await user.type(field, '0')

    for (const attempt of [1, 2]) {
      await user.click(pill('Répondre'))
      await waitFor(() => expect(field, `refus ${attempt}`).toHaveFocus())
      expect(field).toHaveAttribute('aria-invalid', 'true')
    }
    expect(sent).toEqual([])
  })

  it('une quantité tapée sans unité compte des pièces', async () => {
    fakeApi(
      {
        ...GRATIN,
        questions: [{ id: 'q', kind: 'quantity', ingredient_id: 'i5', choices: [] }],
      },
      DONE,
    )
    const sent = answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('Autre'))
    await user.type(within(question()).getByRole('textbox', { name: 'Quelle quantité\u202f?' }), '3')
    await user.type(
      within(question()).getByRole('textbox', {
        name: 'Quelle unité\u202f? (facultatif)',
      }),
      '   ',
    )
    await user.click(pill('Répondre'))

    await waitFor(() =>
      expect(sent.map(({ body }) => body)).toEqual([
        {
          question_id: 'q',
          answer: { kind: 'quantity', quantity: 3, unit: null },
        },
      ]),
    )
  })

  it('« Autre » d’un aliment cherche dans les aliments, et celui qu’on touche répond', async () => {
    fakeApi(
      {
        ...GRATIN,
        questions: [
          {
            id: 'q',
            kind: 'confirm_food',
            ingredient_id: 'i3',
            choices: [{ id: 'f1', name: 'chèvre frais' }],
          },
        ],
      },
      DONE,
    )
    const sent = answers()
    const searched: string[] = []
    serveur.use(
      http.get(`${API}/food-references`, ({ request }) => {
        const url = new URL(request.url)
        searched.push(`${url.searchParams.get('q')}/${url.searchParams.get('limit')}`)
        return HttpResponse.json({
          items: url.searchParams.get('q') === 'zzz' ? [] : [{ id: 'f9', name: 'crème fraîche épaisse' }],
        })
      }),
    )
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('Autre'))
    const search = within(question()).getByRole('searchbox', {
      name: 'Chercher un aliment',
    })
    await user.type(search, 'zzz')
    expect(await within(question()).findByText('Aucun aliment à ce nom.')).toBeInTheDocument()
    await user.clear(search)
    await user.type(search, ' crème ')
    const found = await within(question()).findByRole('list', {
      name: 'Chercher un aliment',
    })
    await user.click(within(found).getByRole('button', { name: 'crème fraîche épaisse' }))

    await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([{ question_id: 'q', answer: { kind: 'food', food_id: 'f9' } }]))
    expect(searched).not.toContain('z/8')
    expect(searched).toContain('crème/8')
  })

  it('une question qui a changé entre-temps (409) : Popote le dit, et le brouillon relu montre où on en est', async () => {
    const api = fakeApi(GRATIN, DONE)
    answers(refusal(409, 'question_changee'))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('30 min'))

    await waitFor(() => expect(read(bubble())).toBe('Ça a bougé entre-temps. Voici où on en est.'))
    expect(api.reads()).toBe(2)
    expect(screen.queryByRole('region', { name: /combien/ })).toBeNull()
  })

  it('une panne le dit, et la question reste', async () => {
    fakeApi(GRATIN)
    answers(() => HttpResponse.json({ code: 'interne', title: 'Erreur', status: 500 }, { status: 500 }))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(pill('30 min'))

    await waitFor(() => expect(within(bubble() as HTMLElement).queryByText(/Tout y est|Ça a bougé/)).toBeNull())
    await waitFor(() => expect(read(bubble())).not.toBe('J’ai lu ta recette. Regarde si j’ai bon.'))
    expect(read(question().querySelector('p'))).toBe('« Laisse reposer » : combien de temps ?')
  })

  it('« Garder la recette » reste en pause tant qu’il manque le titre, les parts ou une ligne ; les parts demandées ne comptent qu’une fois', async () => {
    fakeApi({
      ...GRATIN,
      title: null,
      servings: null,
      questions: [{ id: 'q', kind: 'servings', choices: [2] }],
      missing: ['title', 'servings'],
    })
    const sent = keeps()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    expect(screen.getByText('Il me manque 2 choses')).toBeInTheDocument()
    const keep = screen.getByRole('button', { name: 'Garder la recette' })
    expect(keep).toHaveAttribute('aria-disabled', 'true')
    await user.click(keep)
    expect(sent).toEqual([])
  })

  it('garde la recette sur la version lue : tampon « Gardée », « C’est rangé dans tes recettes. » qui prend le focus, et le lien vers elle', async () => {
    fakeApi(DONE, { ...head, state: 'kept', recipe_id: RECIPE_ID })
    const sent = keeps()
    const { user, routeur } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    const said = await screen.findByText('C’est rangé dans tes recettes.')
    expect(sent.map(({ body }) => body)).toEqual([{ force: false, as_new: false }])
    expect(sent[0]!.headers.get('If-Match')).toBe('"v3"')
    expect(sent[0]!.headers.get('Idempotency-Key')).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(screen.getByText('Gardée')).toBeInTheDocument()
    await waitFor(() => expect(said.parentElement).toHaveFocus())
    // Le titre du brouillon parti, l'écran garde son titre de niveau 1 et son retour.
    expect(screen.getByRole('heading', { level: 1 })).toBe(said.parentElement)
    expect(screen.getByRole('link', { name: 'Retour à l’ajout' })).toHaveAttribute('href', '/recettes/ajouter')
    expect(routeur.state.location.pathname).toBe(`/recettes/brouillon/${ID}`)
    expect(screen.getByRole('link', { name: 'Voir la recette' })).toHaveAttribute('href', `/recettes/${RECIPE_ID}`)
  })

  it('« Garder quand même » garde avec les questions qui restent', async () => {
    fakeApi(GRATIN)
    const sent = keeps()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder quand même' }))

    await screen.findByText('Gardée')
    expect(sent.map(({ body }) => body)).toEqual([{ force: true, as_new: false }])
    expect(sent[0]!.headers.get('If-Match')).toBe('"v2"')
  })

  it('une recette inventée avec une étape à vérifier ne se garde pas avant d’y avoir répondu', async () => {
    fakeApi({
      ...GRATIN,
      source: 'invented',
      questions: [
        {
          id: 'q',
          kind: 'verify_step',
          step_id: 's2',
          checks: ['oven_temperature'],
        },
      ],
    })
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(screen.getByText('Une étape est à vérifier').parentElement).toHaveTextContent('Une étape est à vérifier avant de garder.')
    expect(screen.getByRole('button', { name: 'Garder quand même' })).toHaveAttribute('aria-disabled', 'true')
  })

  it.each([
    [412, 'precondition_echouee'],
    [409, 'questions_restantes'],
  ])('un brouillon qui a bougé avant la garde (%i %s) : Popote le dit, le relit et mène à sa question', async (status, code) => {
    const api = fakeApi(DONE, GRATIN)
    keeps(refusal(status, code))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await waitFor(() => expect(read(bubble())).toBe('Ça a bougé entre-temps. Voici où on en est.'))
    expect(api.reads()).toBe(2)
    await waitFor(() => expect(question().querySelector('p')).toHaveFocus())
    expect(screen.getByRole('button', { name: 'Garder quand même' })).toBeInTheDocument()
  })

  it('gardé par l’autre cuisinier entre-temps : le brouillon relu mène à sa recette', async () => {
    fakeApi(DONE, { ...head, state: 'kept', recipe_id: RECIPE_ID })
    keeps(refusal(409, 'brouillon_garde'))
    const { user, routeur } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe(`/recettes/${RECIPE_ID}`))
  })

  it('gardée, une recette se relit partout : sa fiche déjà lue montre la correction', async () => {
    fakeApi({ ...DONE, source: 'correction' })
    keeps(() => HttpResponse.json({ recipe_id: RECIPE_ID }))
    const { user, queryClient } = mount()
    queryClient.setQueryData(['recettes', 'fiche', RECIPE_ID, null], { id: RECIPE_ID })
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await screen.findByText('Gardée')
    expect(queryClient.getQueryState(['recettes', 'fiche', RECIPE_ID, null])?.isInvalidated).toBe(true)
  })

  it.each([
    ['recette_modifiee', 'La recette a changé depuis que tu la corriges. Rouvre-la depuis sa fiche pour repartir de la version à jour.'],
    ['recette_en_cuisine', 'Elle est en cuisine en ce moment. Garde ta correction une fois la session finie.'],
  ])('une correction refusée (409 %s) le dit, le focus sur Popote en haut de l’écran, et le brouillon reste', async (code, phrase) => {
    const api = fakeApi({ ...DONE, source: 'correction' })
    keeps(refusal(409, code))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await waitFor(() => expect(read(bubble())).toBe(phrase))
    // « Garder » est en bas de la page : le refus, dit tout en haut, ne se verrait pas sans y mener.
    await waitFor(() => expect(bubble()).toHaveFocus())
    expect(api.reads()).toBe(1)
    expect(screen.getByRole('button', { name: 'Garder la recette' })).toBeInTheDocument()
  })

  it('une correction d’une recette du catalogue déjà corrigée ailleurs mène à la version du foyer', async () => {
    fakeApi({ ...DONE, source: 'correction' })
    keeps(() =>
      HttpResponse.json(
        { code: 'recette_deja_remplacee', title: 'Refus', status: 409, recipe_id: RECIPE_ID },
        { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
      ),
    )
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await waitFor(() => expect(read(bubble())).toBe('Elle a déjà été corrigée : corrige plutôt votre version.'))
    await waitFor(() => expect(bubble()).toHaveFocus())
    expect(screen.getByRole('link', { name: 'Voir votre version' })).toHaveAttribute('href', `/recettes/${RECIPE_ID}`)
  })

  it('une correction dont la recette a été supprimée entre-temps le dit, et se garde comme nouvelle recette', async () => {
    fakeApi({ ...DONE, source: 'correction' })
    let kept = 0
    const sent = keeps(() =>
      kept++ === 0 ? refusal(409, 'recette_supprimee')() : HttpResponse.json({ recipe_id: RECIPE_ID }, { status: 201 }),
    )
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await waitFor(() =>
      expect(read(bubble())).toBe('Cette recette a été supprimée entre-temps. Ta correction peut devenir une nouvelle recette.'),
    )
    await waitFor(() => expect(bubble()).toHaveFocus())
    await user.click(screen.getByRole('button', { name: 'La garder comme nouvelle recette' }))

    await screen.findByText('Gardée')
    expect(sent.map(({ body }) => body)).toEqual([
      { force: false, as_new: false },
      { force: false, as_new: true },
    ])
  })

  it('une correction ouverte sans page d’avant : Popote invite à corriger, et « Retour » mène aux recettes', async () => {
    fakeApi({ ...DONE, source: 'correction' })
    serveur.use(http.get(`${API}/recipes`, () => HttpResponse.json({ items: [], next_cursor: null })))
    const { user, routeur } = mount()
    await screen.findByRole('heading', { level: 1 })

    expect(read(bubble())).toBe('Corrige ce qui ne va pas. Je recalcule le reste.')
    await user.click(screen.getByRole('link', { name: 'Retour' }))
    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes'))
  })
})

describe('« Garder cette photo pour le plat »', () => {
  const OTHER = '00000000-0000-4000-8000-0000000000d2'
  const PHOTO = new Blob(['la page 1, réduite'], { type: 'image/jpeg' })
  const choice = () => screen.queryByRole('checkbox', { name: 'Garder cette photo pour le plat' })
  afterEach(() => {
    forgetDishPhoto(ID)
    forgetDishPhoto(OTHER)
    vi.restoreAllMocks()
  })

  /** Les photos reçues par l'API pour la recette gardée ; chacune rend `reply` (par défaut `204`). */
  function photos(reply: () => Response | Promise<Response> = () => new HttpResponse(null, { status: 204 })) {
    const sent: { bytes: string; headers: Headers }[] = []
    serveur.use(
      http.put(`${API}/recipes/${RECIPE_ID}/photo`, async ({ request }) => {
        sent.push({ bytes: await request.text(), headers: request.headers })
        return reply()
      }),
    )
    return sent
  }

  it('n’est proposé que pour le brouillon dont on vient de lire les photos', async () => {
    rememberDishPhoto(OTHER, PHOTO)
    fakeApi(DONE)
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(screen.getByRole('button', { name: 'Garder la recette' })).toBeInTheDocument()
    expect(choice()).toBeNull()
  })

  it('montre la première photo, décochée : gardée sans qu’on le demande, la recette part seule, et la photo est oubliée', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    rememberDishPhoto(ID, PHOTO)
    fakeApi(DONE)
    const kept = keeps()
    const sent = photos()
    const { user, container } = mount()
    await screen.findByRole('heading', { level: 1 })

    expect(choice()).not.toBeChecked()
    const shown = screen.getByRole('img', { name: 'Ta première photo' }).getAttribute('src')
    expect(shown).toMatch(/^blob:/)
    expect(await verifieAxe(container)).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await screen.findByText('Gardée')
    expect(kept).toHaveLength(1)
    expect(sent).toEqual([])
    expect(dishPhotoOf(ID)).toBeNull()
    expect(revoke).toHaveBeenCalledWith(shown)
  })

  it('cochée, elle part sur la recette gardée, telle quelle et sans clé d’idempotence ; la fiche se relit ensuite', async () => {
    rememberDishPhoto(ID, PHOTO)
    fakeApi(DONE)
    keeps()
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const sent = photos(async () => {
      await held
      return new HttpResponse(null, { status: 204 })
    })
    const { user, queryClient } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(choice()!)
    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await screen.findByText('Gardée')
    expect(await screen.findByText('J’ajoute la photo…')).toBeInTheDocument()
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]!.bytes).toBe('la page 1, réduite')
    expect(sent[0]!.headers.get('Content-Type')).toBe('image/jpeg')
    expect(sent[0]!.headers.get('Idempotency-Key')).toBeNull()
    queryClient.setQueryData(['recettes', 'fiche', RECIPE_ID, null], { id: RECIPE_ID })
    release()
    await waitFor(() => expect(screen.queryByText('J’ajoute la photo…')).toBeNull())
    expect(queryClient.getQueryState(['recettes', 'fiche', RECIPE_ID, null])?.isInvalidated).toBe(true)
    expect(dishPhotoOf(ID)).toBeNull()
  })

  it('refusée, la photo le dit sans défaire la recette gardée ; « Réessayer » la renvoie', async () => {
    rememberDishPhoto(ID, PHOTO)
    fakeApi(DONE)
    keeps()
    const replies = [refusal(422, 'lecture_illisible'), () => new HttpResponse(null, { status: 204 })]
    const sent = photos(() => replies.shift()!())
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(choice()!)
    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    expect(read(await screen.findByRole('alert'))).toBe('Je n’ai pas pu ajouter la photo. La recette, elle, est gardée.')
    expect(screen.getByText('Gardée')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(sent.map(({ bytes }) => bytes)).toEqual(['la page 1, réduite', 'la page 1, réduite'])
    expect(dishPhotoOf(ID)).toBeNull()
  })
})

describe('« Je l’ajoute à la session ? », après « Gardée »', () => {
  const KEPT = householdRecipe(1)
  const MENU = sessionId(1)
  const ask = () => screen.queryByText('Je l’ajoute à la session ?')

  /** Garde la recette, que l'API rend sous l'identifiant de `KEPT`, et attend le tampon. */
  async function keepIt() {
    fakeApi(DONE)
    keeps(() => HttpResponse.json({ recipe_id: KEPT.item.id }, { status: 201 }))
    const mounted = mount()
    await screen.findByRole('heading', { level: 1 })
    await mounted.user.click(screen.getByRole('button', { name: 'Garder la recette' }))
    await screen.findByText('Gardée')
    return mounted
  }

  it('ne demande rien quand aucune session n’est au menu', async () => {
    const cooking = fakeCooking(serveur, [session(1, { state: 'shopping' })], { recipes: [KEPT] })
    await keepIt()

    await waitFor(() => expect(cooking.reads).toContain('state'))
    expect(ask()).toBeNull()
    expect(screen.queryByRole('button', { name: /^Oui/ })).toBeNull()
  })

  it('« Oui, 4 parts » la retient au menu avec les parts qu’elle écrit, sous une clé ; « Voir le menu » mène à la session', async () => {
    const cooking = fakeCooking(serveur, [session(1)], { recipes: [KEPT] })
    const { user, container } = await keepIt()

    expect(await screen.findByText('Je l’ajoute à la session ?')).toBeInTheDocument()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Oui, 4 parts' }))

    // Le bouton qui avait le focus s'en va : la phrase qui le remplace le reprend (WCAG 2.4.3).
    await waitFor(() => expect(screen.getByText('C’est au menu.')).toHaveFocus())
    expect(cooking.writes).toEqual([
      {
        method: 'POST',
        path: `recipes/${MENU}`,
        key: expect.stringMatching(/^"[0-9a-f-]{36}"$/),
        body: { recipe_id: KEPT.item.id, servings: 4 },
      },
    ])
    expect(cooking.find(MENU)?.recipes.map(({ recipe_id }) => recipe_id)).toEqual([KEPT.item.id])
    expect(screen.queryByRole('button', { name: 'Oui, 4 parts' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Voir le menu' })).toHaveAttribute('href', `/cuisiner/session/${MENU}`)
  })

  it('« Pas cette fois » ne retient rien, et la question s’en va', async () => {
    const cooking = fakeCooking(serveur, [session(1)], { recipes: [KEPT] })
    const { user } = await keepIt()

    await user.click(await screen.findByRole('button', { name: 'Pas cette fois' }))

    expect(ask()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Oui, 4 parts' })).toBeNull()
    expect(cooking.writes).toEqual([])
    expect(screen.getByRole('link', { name: 'Voir la recette' })).toBeInTheDocument()
    // Le bouton qui avait le focus s'en va : « C'est rangé dans tes recettes. » le reprend (WCAG 2.4.3).
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('un menu plein le dit, sans défaire la recette gardée', async () => {
    const full = Array.from({ length: 8 }, (_, rank) => ({
      recipe_id: recipeId(10 + rank),
      title: `Recette ${10 + rank}`,
      image_id: null,
      servings: 1,
      recipe_servings: 1,
    }))
    fakeCooking(serveur, [session(1, { recipes: full })], { recipes: [KEPT] })
    const { user } = await keepIt()

    await user.click(await screen.findByRole('button', { name: 'Oui, 4 parts' }))

    expect(await screen.findByText('8 recettes au plus dans une session.')).toBeInTheDocument()
    expect(ask()).toBeNull()
    expect(screen.getByText('Gardée')).toBeInTheDocument()
    expect(screen.queryByText('C’est au menu.')).toBeNull()
  })

  it('une session qui a quitté le menu entre-temps le dit, au lieu de faire disparaître la question', async () => {
    const cooking = fakeCooking(serveur, [session(1)], { recipes: [KEPT] })
    const { user } = await keepIt()
    const yes = await screen.findByRole('button', { name: 'Oui, 4 parts' })
    cooking.change(MENU, { state: 'shopping' })
    serveur.use(http.post(`${API}/cooking-sessions/${MENU}/recipes`, () => problem(409, 'session_etat_incompatible')))

    await user.click(yes)

    expect(await screen.findByText('La cuisine a commencé : le menu ne change plus.')).toBeInTheDocument()
    await waitFor(() => expect(cooking.reads.filter((read) => read === 'state').length).toBeGreaterThan(1))
    expect(screen.getByText('La cuisine a commencé : le menu ne change plus.')).toBeInTheDocument()
  })
})

// Tout se corrige (spec § 8.4) : chaque correction envoie le brouillon entier, sur la version lue, puis le relit.
const AS_SENT = {
  title: 'Gratin de courgettes au chèvre',
  servings: 4,
  ingredients: GRATIN.ingredients.map(({ id, text, quantity, unit, counted, food }) => ({
    id,
    text,
    quantity,
    unit,
    counted,
    food_id: food?.id ?? null,
  })),
  steps: GRATIN.steps.map(({ id, text, minutes, nature, appliance_type, temperature_c }) => ({
    id,
    text,
    minutes,
    nature,
    appliance_type,
    temperature_c,
  })),
}
const [COURGETTES, CREME, FROMAGE, SEL, HUILE, BONHEUR] = AS_SENT.ingredients as [
  (typeof AS_SENT.ingredients)[number],
  ...(typeof AS_SENT.ingredients)[number][],
]
const [COUPE, ENFOURNE, REPOSE] = AS_SENT.steps as [(typeof AS_SENT.steps)[number], ...(typeof AS_SENT.steps)[number][]]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Les corrections reçues par l'API ; chacune rend `reply` (par défaut la version suivante). */
function edits(reply: () => Response = () => HttpResponse.json({ id: ID, version: 3 })) {
  const sent: Sent[] = []
  serveur.use(
    http.put(`${API}/recipe-drafts/${ID}`, async ({ request }) => {
      sent.push({ body: await request.json(), headers: request.headers })
      return reply()
    }),
  )
  return sent
}
const lineButton = (text: string) => within(ingredients()).getByRole('button', { name: (name) => name.startsWith(text) })
const stepButton = (text: string) => within(steps()).getByRole('button', { name: (name) => name.includes(text) })
const editor = () => within(ticket()).getByRole('form')
const field = (name: string) => within(editor()).getByRole('textbox', { name })
const MANUAL: ReadyDraft = {
  ...head,
  source: 'manual',
  state: 'ready',
  title: null,
  servings: null,
  servings_origin: 'said',
  ingredients: [],
  steps: [],
  values: null,
  values_unknown: null,
  questions: [],
  missing: ['title', 'servings', 'ingredient_or_step'],
  parts: [],
  without_steps: false,
}

describe('Tout se corrige : les lignes, les étapes, leur ordre', () => {
  it('toucher une ligne l’ouvre, remplie de ce qu’elle dit ; « Enregistrer » envoie le brouillon entier sur la version lue, et le focus revient à la ligne', async () => {
    const api = fakeApi(GRATIN, {
      ...GRATIN,
      version: 3,
      ingredients: [{ ...GRATIN.ingredients[0]!, text: '600 g de courgettes', quantity: 600 }],
    })
    const sent = edits()
    const { user, container } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('800 g de courgettes'))
    expect(editor()).toHaveAccessibleName('Corriger «\u00a0800 g de courgettes\u00a0»')
    expect(field('La ligne')).toHaveValue('800 g de courgettes')
    expect(field('Quantité (facultatif)')).toHaveValue('800')
    expect(field('Unité (facultatif)')).toHaveValue('g')
    expect(within(editor()).getByText('courgette, crue').closest('p')).toHaveTextContent('Aliment reconnu : courgette, crue')
    expect(within(editor()).getByRole('checkbox', { name: 'Pas compté (le sel, un filet d’huile)' })).not.toBeChecked()
    expect(field('La ligne')).toHaveFocus()
    expect(await verifieAxe(container)).toEqual([])

    await user.clear(field('La ligne'))
    await user.type(field('La ligne'), '600 g de courgettes')
    await user.clear(field('Quantité (facultatif)'))
    await user.type(field('Quantité (facultatif)'), '600')
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(lineButton('600 g de courgettes')).toHaveFocus())
    expect(sent.map(({ body }) => body)).toEqual([
      { ...AS_SENT, ingredients: [{ ...COURGETTES, text: '600 g de courgettes', quantity: 600 }, CREME, FROMAGE, SEL, HUILE, BONHEUR] },
    ])
    expect(sent[0]!.headers.get('If-Match')).toBe('"v2"')
    expect(sent[0]!.headers.get('Idempotency-Key')).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(api.reads()).toBe(2)
    expect(within(ticket()).queryByRole('form')).toBeNull()
  })

  it.each([
    ['sa quantité', '800 g de courgettes', '600', 'g', '600 g de courgettes'],
    ['sa quantité et son unité', '800 g de courgettes', '1,5', 'kg', '1,5 kg de courgettes'],
    ['sa quantité, devant une unité au pluriel', '2 pots de crème', '3', 'pot', '3 pots de crème'],
    ['une quantité qu’elle n’écrivait pas', 'du fromage', '100', 'g', 'du fromage'],
  ])('une ligne dont on change %s se réécrit de même, si elle l’écrivait', async (_case, before, quantity, unit, after) => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton(before))
    await user.clear(field('Quantité (facultatif)'))
    await user.type(field('Quantité (facultatif)'), quantity)
    await user.clear(field('Unité (facultatif)'))
    await user.type(field('Unité (facultatif)'), unit)
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    const line = (sent[0]!.body as typeof AS_SENT).ingredients.find((each) => each.text === after)
    expect(line).toMatchObject({ quantity: parseFloat(quantity.replace(',', '.')), unit })
  })

  it.each([
    ['devant une unité au pluriel', '2 pots de crème', '3 pots de crème', 3, 'pot'],
    ['devant son unité', '800 g de courgettes', '600 g de courgettes', 600, 'g'],
  ])('une ligne dont on réécrit seulement le nombre, %s, garde sa quantité d’accord', async (_case, before, after, quantity, unit) => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton(before))
    await user.clear(field('La ligne'))
    await user.type(field('La ligne'), `${after}{Enter}`)

    await waitFor(() => expect(sent).toHaveLength(1))
    const line = (sent[0]!.body as typeof AS_SENT).ingredients.find((each) => each.text === after)
    expect(line).toMatchObject({ quantity, unit })
  })

  it.each([
    ['la quantité laissée telle quelle', '20 cl de crème', null, 'cl'],
    ['une autre quantité', '4 pots de crème', '5', 'pot'],
  ])('une ligne réécrite qui commence par un autre nombre que %s se dit, sans rien envoyer', async (_case, after, quantity, unit) => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('2 pots de crème'))
    await user.clear(field('La ligne'))
    await user.type(field('La ligne'), after)
    if (quantity !== null) {
      await user.clear(field('Quantité (facultatif)'))
      await user.type(field('Quantité (facultatif)'), quantity)
    }
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    const written = after.split(' ')[0]!
    expect(within(editor()).getByRole('alert').textContent).toBe(
      `La ligne commence par ${written}\u202f: mets la même quantité, ou corrige la ligne.`,
    )
    expect(field('Quantité (facultatif)')).toHaveFocus()
    expect(sent).toEqual([])

    await user.clear(field('Quantité (facultatif)'))
    await user.type(field('Quantité (facultatif)'), written)
    await user.clear(field('Unité (facultatif)'))
    await user.type(field('Unité (facultatif)'), unit)
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).ingredients[1]).toEqual({ ...CREME, text: after, quantity: Number(written), unit })
  })

  it('une quantité et une unité vidées deviennent nulles ; une quantité qui n’est pas un nombre positif se dit, sans rien envoyer', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('2 pots de crème'))
    await user.clear(field('Quantité (facultatif)'))
    await user.type(field('Quantité (facultatif)'), '0')
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))
    expect(within(editor()).getByRole('alert')).toHaveTextContent('Plus de 0, et 100 000 au plus.')
    expect(field('Quantité (facultatif)')).toHaveFocus()
    expect(sent).toEqual([])

    await user.clear(field('La ligne'))
    await user.type(field('La ligne'), 'de la crème')
    await user.clear(field('Quantité (facultatif)'))
    await user.clear(field('Unité (facultatif)'))
    await user.type(field('Unité (facultatif)'), '   ')
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).ingredients[1]).toEqual({ ...CREME, text: 'de la crème', quantity: null, unit: null })
  })

  // « 1500 g de farine — quelle quantité ? » : la ligne disait encore le nombre que la quantité vidée n'avait plus.
  it.each([
    ['laissée telle quelle', '800 g de courgettes', '800'],
    ['réécrite', '600 g de courgettes', '600'],
  ])('une ligne %s qui commence par sa quantité ne la perd pas en silence', async (_case, after, written) => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('800 g de courgettes'))
    await user.clear(field('La ligne'))
    await user.type(field('La ligne'), after)
    await user.clear(field('Quantité (facultatif)'))
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    expect(within(editor()).getByRole('alert').textContent).toBe(
      `La ligne commence par ${written}\u202f: mets la même quantité, ou corrige la ligne.`,
    )
    expect(field('Quantité (facultatif)')).toHaveFocus()
    expect(sent).toEqual([])
  })

  it('« Pas compté » et un autre aliment, cherché par son nom, sont envoyés avec la ligne', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    serveur.use(http.get(`${API}/food-references`, () => HttpResponse.json({ items: [{ id: 'f9', name: 'chèvre frais' }] })))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('du fromage'))
    // « laquelle ? » : l'aliment n'est que proposé, pas reconnu.
    expect(within(editor()).getByText('chèvre').closest('p')).toHaveTextContent('Aliment proposé : chèvre')
    await user.click(within(editor()).getByRole('button', { name: 'Changer l’aliment' }))
    expect(within(editor()).getByRole('searchbox', { name: 'Chercher un aliment' })).toHaveFocus()
    await user.type(within(editor()).getByRole('searchbox', { name: 'Chercher un aliment' }), 'chèvre{Enter}')
    await user.click(await within(editor()).findByRole('button', { name: 'chèvre frais' }))
    expect(sent).toEqual([])
    expect(within(editor()).queryByRole('searchbox')).toBeNull()
    expect(within(editor()).getByText('chèvre frais').closest('p')).toHaveTextContent('Aliment choisi : chèvre frais')
    // Le bouton choisi disparaît avec la recherche : le focus revient là où elle s'est ouverte, pas en haut de la page.
    expect(within(editor()).getByRole('button', { name: 'Changer l’aliment' })).toHaveFocus()
    await user.click(within(editor()).getByRole('checkbox', { name: 'Pas compté (le sel, un filet d’huile)' }))
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).ingredients[2]).toEqual({ ...FROMAGE, food_id: 'f9', counted: false })
  })

  it('une ligne vidée ne part pas : il faut l’écrire', async () => {
    fakeApi(GRATIN)
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('sel, poivre'))
    await user.clear(field('La ligne'))
    await user.type(field('La ligne'), '   {Enter}')

    expect(within(editor()).getByRole('alert')).toHaveTextContent('Écris la ligne.')
    expect(sent).toEqual([])
  })

  it('« Retirer » envoie le brouillon sans la ligne, et le focus va à la ligne suivante', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3, ingredients: GRATIN.ingredients.filter(({ id }) => id !== 'i3') })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('du fromage'))
    await user.click(within(editor()).getByRole('button', { name: 'Retirer' }))

    await waitFor(() => expect(lineButton('sel, poivre')).toHaveFocus())
    expect(sent.map(({ body }) => body)).toEqual([{ ...AS_SENT, ingredients: [COURGETTES, CREME, SEL, HUILE, BONHEUR] }])
  })

  it('« Retirer » la dernière ligne pose le focus sur celle d’avant', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3, ingredients: GRATIN.ingredients.slice(0, 5) })
    edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('un zeste de bonheur'))
    await user.click(within(editor()).getByRole('button', { name: 'Retirer' }))

    await waitFor(() => expect(lineButton('de l’huile')).toHaveFocus())
  })

  it('« Retirer » la seule ligne pose le focus sur « Ajouter un ingrédient »', async () => {
    const alone = { ...GRATIN, ingredients: GRATIN.ingredients.slice(0, 1) }
    fakeApi(alone, { ...alone, version: 3, ingredients: [] })
    edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('800 g de courgettes'))
    await user.click(within(editor()).getByRole('button', { name: 'Retirer' }))

    await waitFor(() => expect(within(ticket()).getByRole('button', { name: 'Ajouter un ingrédient' })).toHaveFocus())
  })

  it('« Ajouter un ingrédient » ajoute une ligne neuve à la fin, sous un identifiant tiré par l’écran', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(within(ticket()).getByRole('button', { name: 'Ajouter un ingrédient' }))
    expect(editor()).toHaveAccessibleName('Ajouter un ingrédient')
    expect(within(editor()).queryByRole('button', { name: 'Retirer' })).toBeNull()
    await user.type(field('La ligne'), '1 oignon')
    await user.type(field('Quantité (facultatif)'), '1')
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    const added = (sent[0]!.body as typeof AS_SENT).ingredients
    expect(added.slice(0, 6)).toEqual(AS_SENT.ingredients)
    expect(added[6]).toEqual({ id: expect.stringMatching(UUID), text: '1 oignon', quantity: 1, unit: null, counted: true, food_id: null })
  })

  it('« Annuler » et Échap referment la ligne sans rien envoyer, et le focus revient à elle', async () => {
    fakeApi(GRATIN)
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('de l’huile'))
    await user.type(field('La ligne'), ' d’olive')
    await user.click(within(editor()).getByRole('button', { name: 'Annuler' }))
    expect(lineButton('de l’huile')).toHaveFocus()

    await user.click(stepButton('Enfourne'))
    await user.keyboard('{Escape}')
    expect(stepButton('Enfourne')).toHaveFocus()
    expect(lineButton('de l’huile')).toHaveAccessibleName(/^de l’huile/)
    expect(sent).toEqual([])
  })

  it('ce qu’on écrit dans une ligne ouverte ne se jette pas sans le demander : « Continuer d’écrire » le garde, « Jeter » ouvre l’autre ligne', async () => {
    fakeApi(GRATIN)
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(within(ticket()).getByRole('button', { name: 'Ajouter une étape' }))
    await user.type(field('L’étape'), 'Parsemer de persil.')
    await user.click(stepButton('Enfourne'))
    expect(editor()).toHaveAccessibleName('Ajouter une étape')
    const question = within(editor()).getByRole('group', { name: 'Pas encore enregistré. Je jette ce que tu as écrit\u202f?' })
    expect(within(question).getByRole('button', { name: 'Continuer d’écrire' })).toHaveFocus()

    await user.click(within(question).getByRole('button', { name: 'Continuer d’écrire' }))
    expect(within(editor()).queryByRole('group', { name: /^Pas encore enregistré/ })).toBeNull()
    expect(field('L’étape')).toHaveFocus()
    expect(field('L’étape')).toHaveValue('Parsemer de persil.')

    await user.click(lineButton('de l’huile'))
    await user.click(within(editor()).getByRole('button', { name: 'Jeter' }))
    expect(editor()).toHaveAccessibleName('Corriger «\u00a0de l’huile\u00a0»')
    expect(field('La ligne')).toHaveFocus()

    await user.click(stepButton('Enfourne'))
    expect(editor()).toHaveAccessibleName('Corriger l’étape 2')
    expect(sent).toEqual([])
  })

  it('déplacer une étape pendant qu’une ligne écrite est ouverte le demande aussi ; « Jeter » la déplace', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3, steps: [GRATIN.steps[1]!, GRATIN.steps[0]!, GRATIN.steps[2]!] })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(within(ticket()).getByRole('button', { name: 'Ajouter une étape' }))
    await user.type(field('L’étape'), 'Parsemer de persil.')
    within(steps()).getByRole('button', { name: 'Déplacer l’étape 1' }).focus()
    await user.keyboard('{ArrowDown}')
    expect(sent).toEqual([])
    expect(field('L’étape')).toHaveValue('Parsemer de persil.')

    await user.click(within(editor()).getByRole('button', { name: 'Jeter' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).steps).toEqual([ENFOURNE, COUPE, REPOSE])
  })

  it('une étape se corrige : le geste, la durée, la nature, l’appareil et sa température', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(stepButton('Enfourne'))
    expect(editor()).toHaveAccessibleName('Corriger l’étape 2')
    expect(field('L’étape')).toHaveValue('Enfourne')
    expect(field('Durée en minutes (facultatif)')).toHaveValue('40')
    expect(within(editor()).getByRole('radio', { name: 'sans toi' })).toBeChecked()
    expect(within(editor()).getByRole('radio', { name: 'Four' })).toBeChecked()
    expect(field('Température en °C (facultatif)')).toHaveValue('400')

    await user.clear(field('Température en °C (facultatif)'))
    await user.type(field('Température en °C (facultatif)'), '200')
    await user.clear(field('Durée en minutes (facultatif)'))
    await user.type(field('Durée en minutes (facultatif)'), '35')
    await user.click(within(editor()).getByRole('radio', { name: 'à surveiller' }))
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).steps).toEqual([
      COUPE,
      { ...ENFOURNE, minutes: 35, nature: 'watch', temperature_c: 200 },
      REPOSE,
    ])
  })

  it('sans four, pas de température ; une durée hors de 1 à 2 880 minutes entières se dit, sans rien envoyer', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(stepButton('Enfourne'))
    await user.click(within(editor()).getByRole('radio', { name: 'Plaques' }))
    expect(within(editor()).queryByRole('textbox', { name: 'Température en °C (facultatif)' })).toBeNull()
    await user.clear(field('Durée en minutes (facultatif)'))
    for (const typed of ['2881', '2,5', '1h30']) {
      await user.clear(field('Durée en minutes (facultatif)'))
      await user.type(field('Durée en minutes (facultatif)'), typed)
      await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))
      expect(within(editor()).getByRole('alert')).toHaveTextContent('Un nombre entier de minutes, de 1 à 2 880 (48 heures) : 90 pour 1 h 30.')
    }
    expect(sent).toEqual([])

    await user.clear(field('Durée en minutes (facultatif)'))
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).steps[1]).toEqual({
      ...ENFOURNE,
      minutes: null,
      appliance_type: 'plaques',
      temperature_c: null,
    })
  })

  it('une étape se dit sur chaque appareil du catalogue : au micro-ondes, sans température (verif-monde-cuisine, 17/12)', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(stepButton('Enfourne'))
    const appliances = within(within(editor()).getByRole('group', { name: 'L’appareil' })).getAllByRole('radio')
    expect(appliances.map((radio) => radio.closest('label')?.textContent)).toEqual([
      'Aucun',
      'Four',
      'Plaques',
      'Micro-ondes',
      'Autocuiseur',
      'Robot cuiseur',
      'Blender',
      'Batteur',
      'Friteuse à air',
    ])
    await user.click(within(editor()).getByRole('radio', { name: 'Micro-ondes' }))
    expect(within(editor()).queryByRole('textbox', { name: 'Température en °C (facultatif)' })).toBeNull()
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).steps[1]).toEqual({ ...ENFOURNE, appliance_type: 'micro_ondes', temperature_c: null })
  })

  it('« Ajouter une étape » et « Retirer » une étape', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 }, { ...GRATIN, version: 4 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(within(ticket()).getByRole('button', { name: 'Ajouter une étape' }))
    await user.type(field('L’étape'), 'Sers chaud')
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).steps[3]).toEqual({
      id: expect.stringMatching(UUID),
      text: 'Sers chaud',
      minutes: null,
      nature: null,
      appliance_type: null,
      temperature_c: null,
    })

    await waitFor(() => expect(within(ticket()).queryByRole('form')).toBeNull())
    await user.click(stepButton('Coupe les courgettes'))
    await user.click(within(editor()).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect((sent[1]!.body as typeof AS_SENT).steps).toEqual([ENFOURNE, REPOSE])
    expect(sent[1]!.headers.get('If-Match')).toBe('"v3"')
  })

  it('« Retirer » une étape pose le focus sur l’étape suivante, pas sur « Ajouter une étape »', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3, steps: GRATIN.steps.slice(1) })
    edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(stepButton('Coupe les courgettes'))
    await user.click(within(editor()).getByRole('button', { name: 'Retirer' }))

    await waitFor(() => expect(stepButton('Enfourne')).toHaveFocus())
  })

  it('une étape se déplace au clavier, d’une flèche ; le focus la suit, et la première ne monte pas plus haut', async () => {
    const moved = { ...GRATIN, version: 3, steps: [GRATIN.steps[1]!, GRATIN.steps[0]!, GRATIN.steps[2]!] }
    fakeApi(GRATIN, moved)
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    const handle = within(steps()).getByRole('button', { name: 'Déplacer l’étape 1' })
    expect(handle).toHaveAccessibleDescription('Glisse-la, ou flèches haut et bas.')
    handle.focus()
    await user.keyboard('{ArrowUp}')
    expect(sent).toEqual([])
    await user.keyboard('{ArrowDown}')

    await waitFor(() => expect(within(steps()).getByRole('button', { name: 'Déplacer l’étape 2' })).toHaveFocus())
    expect(sent.map(({ body }) => body)).toEqual([{ ...AS_SENT, steps: [ENFOURNE, COUPE, REPOSE] }])
    expect(lines(steps())[0]).toMatch(/^1 Enfourne/)
  })

  it('une étape se glisse du doigt : lâchée deux étapes plus bas, elle y prend sa place', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    const sent = edits()
    mount()
    await screen.findByRole('heading', { level: 1 })
    for (const row of within(steps()).getAllByRole('listitem')) {
      row.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 60 })
    }

    const handle = within(steps()).getByRole('button', { name: 'Déplacer l’étape 1' })
    fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientY: 170 })
    fireEvent.pointerMove(handle, { pointerId: 1, pointerType: 'touch', clientY: 225 })
    fireEvent.pointerUp(handle, { pointerId: 1, pointerType: 'touch', clientY: 225 })

    await waitFor(() => expect(sent).toHaveLength(1))
    expect((sent[0]!.body as typeof AS_SENT).steps).toEqual([ENFOURNE, REPOSE, COUPE])
  })

  it('un brouillon écrit à la main se remplit : le titre, les parts, une première ligne', async () => {
    fakeApi(MANUAL, { ...MANUAL, version: 3, title: 'Soupe', missing: ['servings', 'ingredient_or_step'] })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1, name: 'Sans titre' })

    expect(within(ticket()).getByRole('heading', { name: 'Ingrédients' })).toBeInTheDocument()
    expect(within(ticket()).getByRole('button', { name: 'Ajouter un ingrédient' })).toBeInTheDocument()
    expect(within(ticket()).getByRole('button', { name: 'Ajouter une étape' })).toBeInTheDocument()

    await user.click(within(ticket()).getByRole('button', { name: 'Sans titre' }))
    expect(editor()).toHaveAccessibleName('Le titre')
    await user.type(field('Le titre'), '  Soupe {Enter}')

    await screen.findByRole('heading', { level: 1, name: 'Soupe' })
    expect(sent.map(({ body }) => body)).toEqual([{ title: 'Soupe', servings: null, ingredients: [], steps: [] }])
    expect(within(ticket()).getByRole('button', { name: 'Soupe' })).toHaveFocus()
  })

  it('les parts se changent, de 1 à 20', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3, servings: 6 })
    const sent = edits()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(within(ticket()).getByRole('button', { name: 'Pour 4 parts' }))
    await user.clear(field('Combien de parts\u202f?'))
    await user.type(field('Combien de parts\u202f?'), '21{Enter}')
    expect(within(editor()).getByRole('alert')).toHaveTextContent('Un nombre entier de parts, de 1 à 20.')
    await user.clear(field('Combien de parts\u202f?'))
    await user.type(field('Combien de parts\u202f?'), '6{Enter}')

    await waitFor(() => expect(within(ticket()).getByRole('button', { name: 'Pour 6 parts' })).toHaveFocus())
    expect(sent.map(({ body }) => body)).toEqual([{ ...AS_SENT, servings: 6 }])
  })

  it('un brouillon changé entre-temps (412) : Popote le dit, le relit, et la ligne se referme', async () => {
    const api = fakeApi(GRATIN, { ...GRATIN, version: 5 })
    edits(refusal(412, 'precondition_echouee'))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('sel, poivre'))
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(read(bubble())).toBe('Ça a bougé entre-temps. Voici où on en est.'))
    expect(api.reads()).toBe(2)
    expect(within(ticket()).queryByRole('form')).toBeNull()
  })

  it('une panne le dit, et la ligne reste ouverte avec ce qui a été tapé', async () => {
    const api = fakeApi(GRATIN)
    edits(() => HttpResponse.json({ code: 'interne', title: 'Erreur', status: 500 }, { status: 500 }))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('sel, poivre'))
    await user.type(field('La ligne'), ' du moulin')
    await user.click(within(editor()).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(read(bubble())).not.toBe('J’ai lu ta recette. Regarde si j’ai bon.'), { timeout: 4000 })
    expect(field('La ligne')).toHaveValue('sel, poivre du moulin')
    expect(api.reads()).toBe(1)
  })

  it('un second appui sur « Enregistrer » pendant l’envoi ne corrige pas deux fois', async () => {
    fakeApi(GRATIN, { ...GRATIN, version: 3 })
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const sent: unknown[] = []
    serveur.use(
      http.put(`${API}/recipe-drafts/${ID}`, async ({ request }) => {
        sent.push(await request.json())
        await held
        return HttpResponse.json({ id: ID, version: 3 })
      }),
    )
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(lineButton('sel, poivre'))
    const save = within(editor()).getByRole('button', { name: 'Enregistrer' })
    await user.click(save)
    await user.click(save)
    release()

    await waitFor(() => expect(within(ticket()).queryByRole('form')).toBeNull())
    expect(sent).toHaveLength(1)
  })

  it('60 ingrédients et 40 étapes, c’est le plus : on n’en ajoute plus', async () => {
    const many: ReadyDraft = {
      ...GRATIN,
      ingredients: Array.from({ length: 60 }, (_, rank) => ({ ...GRATIN.ingredients[0]!, id: `i${rank}`, text: `ligne ${rank}` })),
      steps: Array.from({ length: 40 }, (_, rank) => ({ ...GRATIN.steps[0]!, id: `s${rank}`, text: `étape ${rank}` })),
    }
    fakeApi(many)
    mount()
    await screen.findByRole('heading', { level: 1 })

    expect(within(ticket()).queryByRole('button', { name: /^Ajouter/ })).toBeNull()
    expect(within(ticket()).getByText('60 ingrédients au plus.')).toBeInTheDocument()
    expect(within(ticket()).getByText('40 étapes au plus.')).toBeInTheDocument()
  })
})

describe('« Dire ce qui ne va pas » (spec § 8.4)', () => {
  const PHRASE = 'Tu as oublié la température'
  /** La recette corrigée : le titre raccourci, l'étape 2 réécrite, une étape ajoutée, le zeste retiré. */
  const FIXED: ReadyDraft = {
    ...DONE,
    version: 4,
    title: 'Gratin de courgettes',
    ingredients: DONE.ingredients.filter(({ id }) => id !== 'i6'),
    steps: [
      DONE.steps[0]!,
      { ...DONE.steps[1]!, id: 's2b', text: 'Enfourne à 200 °C' },
      DONE.steps[2]!,
      { ...DONE.steps[2]!, id: 's4', text: 'Sers chaud' },
    ],
  }
  const CHANGES = [
    { part: 'title', before: 'Gratin de courgettes au chèvre', after: 'Gratin de courgettes' },
    { part: 'ingredient', change: 'removed', id: 'i6', before: 'un zeste de bonheur', after: null },
    { part: 'step', change: 'changed', id: 's2b', before: 'Enfourne', after: 'Enfourne à 200 °C' },
    { part: 'step', change: 'added', id: 's4', before: null, after: 'Sers chaud' },
  ]
  const fixed = (changes: unknown[] = CHANGES) => () =>
    HttpResponse.json({ draft_id: ID, version: 4, to_buy: [], allergy_notice: null, changes }, { headers: { ETag: '"v4"' } })

  type Adjusted = { body: unknown; ifMatch: string | null }
  /** Les corrections reçues par l'API ; chacune rend `reply`. */
  function adjustments(reply: () => Response | Promise<Response>) {
    const sent: Adjusted[] = []
    serveur.use(
      http.post(`${API}/recipe-drafts/${ID}/adjustments`, async ({ request }) => {
        sent.push({ body: await request.json(), ifMatch: request.headers.get('If-Match') })
        return reply()
      }),
    )
    return sent
  }
  const field = () => screen.getByRole('textbox', { name: 'Dire ce qui ne va pas' })
  const lineOf = (text: string) => within(ticket()).getByText(text).closest('li')!

  async function say(user: ReturnType<typeof userEvent.setup>, phrase = PHRASE) {
    await user.type(field(), phrase)
    await user.click(screen.getByRole('button', { name: 'Corriger' }))
  }

  it('une recette lue se corrige en une phrase : Popote récapitule ce qu’elle a changé, et ses lignes s’éclairent', async () => {
    fakeApi(DONE, FIXED)
    const sent = adjustments(fixed())
    const { user, container } = mount()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('button', { name: 'Autre idée' })).toBeNull()

    await say(user)

    await waitFor(() =>
      expect(read(bubble())).toBe('C’est corrigé : j’ai changé le titre et 1 étape, ajouté 1 étape et retiré 1 ingrédient.'),
    )
    expect(sent).toEqual([{ ifMatch: '"v3"', body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string, phrase: PHRASE } }])
    expect(within(ticket()).getByRole('heading', { level: 1 })).toHaveTextContent('Gratin de courgettes')
    expect(within(lineOf('Enfourne à 200 °C')).getByText('changée')).toBeInTheDocument()
    expect(within(lineOf('Sers chaud')).getByText('changée')).toBeInTheDocument()
    expect(within(lineOf('Coupe les courgettes')).queryByText('changée')).toBeNull()
    expect(within(ticket()).queryByText('un zeste de bonheur')).toBeNull()
    expect(field()).toHaveValue('')
    expect(await verifieAxe(container)).toEqual([])
  })

  it('Popote au repos : « Corriger » est éteint, l’écran dit pourquoi, et rien ne part', async () => {
    resting()
    fakeApi(DONE, FIXED)
    const sent = adjustments(fixed())
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await waitFor(() => expect(field()).toBeDisabled())
    expect(field()).toHaveAccessibleDescription('Je me repose\u202f: je ne corrige plus la recette pour l’instant. Tu peux la corriger toi-même, ligne par ligne.')
    expect(screen.getByRole('button', { name: 'Corriger' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Corriger' }))
    expect(sent).toEqual([])
  })

  it('dit les changements au pluriel, et qu’aucun n’a eu lieu', async () => {
    fakeApi(DONE, FIXED)
    const replies = [
      fixed([
        { part: 'ingredient', change: 'changed', id: 'i1', before: '800 g de courgettes', after: '600 g de courgettes' },
        { part: 'ingredient', change: 'changed', id: 'i2', before: '2 pots de crème', after: '1 pot de crème' },
        { part: 'step', change: 'removed', id: 's1', before: 'Coupe les courgettes', after: null },
        { part: 'step', change: 'removed', id: 's3', before: 'Laisse reposer', after: null },
      ]),
      fixed([]),
    ]
    adjustments(() => replies.shift()!())
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await say(user)
    await waitFor(() => expect(read(bubble())).toBe('C’est corrigé : j’ai changé 2 ingrédients et retiré 2 étapes.'))
    await say(user, 'Encore')
    await waitFor(() => expect(read(bubble())).toBe('Rien n’a changé : dis-le autrement ?'))
  })

  it.each([
    [refusal(422, 'remarque_refusee'), 'Je n’ai pas su corriger la recette ainsi : dis-le autrement.'],
    [refusal(429, 'quota_cuisiner_epuise'), 'Plus de lecture ce mois-ci : ça repart le 1er. Corrige-la toi-même, ligne à ligne.'],
    [refusal(429, 'limite_assistant'), 'Popote a atteint sa limite du jour : elle repart demain.'],
    [refusal(429, 'trop_de_requetes'), 'Trop de demandes. Réessaie dans 10 secondes.'],
    [refusal(503, 'assistant_indisponible'), 'Je n’ai pas réussi à corriger. Réessaie dans un instant.'],
    [refusal(409, 'brouillon_vide'), 'Il n’y a encore rien à corriger : écris d’abord la recette.'],
  ])('une correction qui n’aboutit pas le dit (%#) et laisse la recette et la phrase telles quelles', async (reply, said) => {
    const api = fakeApi(DONE)
    adjustments(reply)
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await say(user)

    await waitFor(() => expect(read(bubble())).toBe(said))
    expect(within(ticket()).getByText('Enfourne')).toBeVisible()
    expect(field()).toHaveValue(PHRASE)
    expect(api.reads()).toBe(1)
  })

  it('dit « Je corrige… » pendant la correction, et un second envoi ne part pas', async () => {
    let finish: () => void = () => {}
    fakeApi(DONE, FIXED)
    const sent = adjustments(async () => {
      await new Promise<void>((resolve) => (finish = resolve))
      return fixed()()
    })
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await say(user)
    await waitFor(() => expect(read(bubble())).toBe('Je corrige…'))
    await user.click(screen.getByRole('button', { name: 'Corriger' }))
    expect(sent).toHaveLength(1)

    finish()
    await waitFor(() => expect(read(bubble())).toMatch(/^C’est corrigé :/))
  })

  it('une recette écrite ou la correction d’une recette gardée se corrigent aussi en parlant ; un brouillon vide, non', async () => {
    fakeApi({ ...DONE, source: 'correction' })
    const first = mount()
    await screen.findByRole('heading', { level: 1 })
    expect(field()).toBeVisible()
    first.unmount()

    fakeApi({ ...DONE, source: 'manual', ingredients: [], steps: [] })
    mount()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('textbox', { name: 'Dire ce qui ne va pas' })).toBeNull()
  })
})

describe('Plusieurs recettes dans un texte (spec § 8.4)', () => {
  const OTHER_ID = '00000000-0000-4000-8000-0000000000d2'
  const ingredient = (id: string, text: string) => ({ ...DONE.ingredients[0]!, id, text })
  const step = (id: string, text: string) => ({ ...DONE.steps[0]!, id, text })
  /** Une tarte et sa pâte, lues d'un seul texte : le choix reste à faire. */
  const TWO: ReadyDraft = {
    ...DONE,
    title: 'Tarte aux pommes',
    ingredients: [ingredient('t1', '4 pommes'), ingredient('t2', '50 g de sucre'), ingredient('p1', '250 g de farine'), ingredient('p2', '125 g de beurre')],
    steps: [step('ps1', 'Mélange la farine et le beurre'), step('ts1', 'Garnis la pâte de pommes')],
    parts: [
      { title: 'Tarte aux pommes', ingredient_ids: ['t1', 't2'], step_ids: ['ts1'] },
      { title: 'Pâte brisée', ingredient_ids: ['p1', 'p2'], step_ids: ['ps1'] },
    ],
  }
  const TOGETHER: ReadyDraft = { ...TWO, version: 4, parts: [] }
  const TART: ReadyDraft = { ...TOGETHER, ingredients: TWO.ingredients.slice(0, 2), steps: TWO.steps.slice(1) }

  type Split = { body: unknown; ifMatch: string | null; key: string | null }
  /** Les choix reçus par l'API ; chacun rend `reply`. */
  function splits(reply: () => Response) {
    const sent: Split[] = []
    serveur.use(
      http.post(`${API}/recipe-drafts/${ID}/splits`, async ({ request }) => {
        sent.push({ body: await request.json(), ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key') })
        return reply()
      }),
    )
    return sent
  }
  const part = (title: string) => screen.getByRole('region', { name: title })

  it('Popote dit ce qu’elle voit, chaque recette avec ses lignes, et ne laisse ni corriger, ni répondre, ni garder avant le choix', async () => {
    fakeApi({ ...TWO, questions: GRATIN.questions })
    const { container } = mount()

    await waitFor(() => expect(read(bubble())).toBe('J’en vois deux : Tarte aux pommes, et Pâte brisée. Je les garde ensemble, ou séparées ?'))
    expect(within(part('Tarte aux pommes')).getAllByRole('listitem').map(pieces)).toEqual(['4 pommes', '50 g de sucre', 'Garnis la pâte de pommes'])
    expect(within(part('Pâte brisée')).getAllByRole('listitem').map(pieces)).toEqual([
      '250 g de farine',
      '125 g de beurre',
      'Mélange la farine et le beurre',
    ])
    expect(screen.getByRole('button', { name: 'Ensemble' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Séparées' })).toBeEnabled()
    expect(screen.queryByRole('article', { name: 'Le récapitulatif' })).toBeNull()
    expect(screen.queryByRole('region', { name: /combien de temps/ })).toBeNull()
    expect(screen.queryByRole('textbox', { name: 'Dire ce qui ne va pas' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Garder/ })).toBeNull()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('trois recettes : Popote les compte en toutes lettres', async () => {
    fakeApi({ ...TWO, parts: [...TWO.parts, { title: 'Crème anglaise', ingredient_ids: [], step_ids: [] }] })
    mount()

    await waitFor(() =>
      expect(read(bubble())).toBe('J’en vois trois : Tarte aux pommes, Pâte brisée, et Crème anglaise. Je les garde ensemble, ou séparées ?'),
    )
  })

  it('« Ensemble » : un seul envoi, sur la version lue, puis la recette entière se relit et Popote reprend la parole', async () => {
    fakeApi(TWO, TOGETHER)
    const sent = splits(() => HttpResponse.json({ drafts: [{ id: ID, version: 4 }] }, { headers: { ETag: '"v4"' } }))
    const { user } = mount()
    const together = await screen.findByRole('button', { name: 'Ensemble' })

    await user.dblClick(together)

    await screen.findByRole('article', { name: 'Le récapitulatif' })
    expect(sent).toEqual([{ body: { mode: 'together' }, ifMatch: '"v3"', key: expect.stringMatching(/^"[0-9a-f-]{36}"$/) as string }])
    expect(lines(ingredients())).toHaveLength(4)
    expect(read(bubble())).toMatch(/^Tout y est\./)
    expect(bubble()).toHaveFocus()
  })

  it('« Séparées » : la première reste ici, les autres ont leur brouillon, et Popote y mène', async () => {
    fakeApi(TWO, TART)
    const sent = splits(() =>
      HttpResponse.json({ drafts: [{ id: ID, version: 4 }, { id: OTHER_ID, version: 1 }] }, { headers: { ETag: '"v4"' } }),
    )
    const { user, container } = mount()

    await user.click(await screen.findByRole('button', { name: 'Séparées' }))

    await waitFor(() => expect(read(bubble())).toBe('C’est séparé. Tarte aux pommes reste ici, Pâte brisée a son brouillon.'))
    expect(sent.map(({ body }) => body)).toEqual([{ mode: 'apart' }])
    expect(lines(ingredients())).toEqual(['4 pommes', '50 g de sucre'].map((text) => expect.stringMatching(new RegExp(`^${text}`)) as string))
    expect(screen.getByRole('link', { name: 'Ouvrir Pâte brisée' })).toHaveAttribute('href', `/recettes/brouillon/${OTHER_ID}`)
    expect(bubble()).toHaveFocus()
    expect(await verifieAxe(container)).toEqual([])
  })

  it('séparées en trois : Popote dit que les autres ont chacune leur brouillon, un lien par recette', async () => {
    const THIRD_ID = '00000000-0000-4000-8000-0000000000d3'
    fakeApi({ ...TWO, parts: [...TWO.parts, { title: 'Crème anglaise', ingredient_ids: [], step_ids: [] }] }, TART)
    splits(() => HttpResponse.json({ drafts: [{ id: ID, version: 4 }, { id: OTHER_ID, version: 1 }, { id: THIRD_ID, version: 1 }] }))
    const { user } = mount()

    await user.click(await screen.findByRole('button', { name: 'Séparées' }))

    await waitFor(() => expect(read(bubble())).toBe('C’est séparé. Tarte aux pommes reste ici, les autres ont chacune leur brouillon.'))
    expect(screen.getByRole('link', { name: 'Ouvrir Pâte brisée' })).toHaveAttribute('href', `/recettes/brouillon/${OTHER_ID}`)
    expect(screen.getByRole('link', { name: 'Ouvrir Crème anglaise' })).toHaveAttribute('href', `/recettes/brouillon/${THIRD_ID}`)
  })

  it.each([
    ['l’autre cuisinier a déjà choisi', refusal(409, 'une_seule_recette')],
    ['la version a changé', refusal(412, 'version_perimee')],
  ])('%s : le brouillon se relit, et Popote dit que ça a bougé', async (_case, reply) => {
    const api = fakeApi(TWO, TOGETHER)
    splits(reply)
    const { user } = mount()

    await user.click(await screen.findByRole('button', { name: 'Ensemble' }))

    await waitFor(() => expect(read(bubble())).toBe('Ça a bougé entre-temps. Voici où on en est.'))
    await screen.findByRole('article', { name: 'Le récapitulatif' })
    expect(api.reads()).toBe(2)
  })
})
