import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Draft, DraftAnswer, DraftQuestion, ReadyDraft } from '../api/ressources/recipe-drafts'
import { creeRouteur } from '../router'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'

// Le récapitulatif d'une recette lue (spec § 8.2), sur le VRAI arbre de routes et le vrai client : seule l'API est simulée. Elle
// rend les états du brouillon l'un après l'autre, le dernier ensuite.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const ID = '00000000-0000-4000-8000-0000000000d1'
const RECIPE_ID = '00000000-0000-4000-8000-000000000001'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  onlineManager.setOnline(true)
  serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM)))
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
  return { routeur, user: userEvent.setup(), ...rendu }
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

  it('les valeurs restent « à calculer » tant qu’une question reste posée', async () => {
    fakeApi(GRATIN)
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
    })
    mount()

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Sans titre')
    expect(read(bubble())).toBe('À toi d’écrire. Le titre, les parts, les ingrédients, les étapes.')
  })

  it.each([
    ['illegible', 'photo', 'Je n’arrive pas à lire. Reprends la photo, bien à plat.'],
    ['quota_exhausted', 'link', 'Plus de lecture ce mois-ci : ça repart le 1er. Tu peux l’écrire toi-même.'],
    ['unavailable', 'text', 'Je n’ai pas réussi à lire. Réessaie dans un instant.'],
  ] as const)('une lecture qui a échoué (%s) le dit, et « Reprendre » revient à l’ajout', async (reason, source, said) => {
    fakeApi({ ...head, source, state: 'failed', reason })
    const { user, routeur } = mount()

    await waitFor(() => expect(read(bubble())).toBe(said))
    await user.click(screen.getByRole('link', { name: 'Reprendre' }))

    await waitFor(() => expect(routeur.state.location.pathname).toBe('/recettes/ajouter'))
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

  it('un brouillon introuvable (échu, ou d’un autre foyer) le dit', async () => {
    fakeApi(() => HttpResponse.json({ code: 'brouillon_introuvable', title: 'Introuvable', status: 404 }, { status: 404 }))
    mount()

    expect(await screen.findByRole('heading', { level: 1 })).not.toHaveTextContent('Gratin')
    expect(screen.queryByRole('article', { name: 'Le récapitulatif' })).not.toBeInTheDocument()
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
const question = () => screen.getByRole('region', { name: /combien|lequel|quelle|vérifier|parts/ })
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
      name: 'Combien de grammes ?',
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
    expect(within(question()).getByRole('textbox', { name: 'Combien de grammes ?' })).toBeInTheDocument()
    unmount()

    fakeApi({
      ...GRATIN,
      questions: [{ id: 'q', kind: 'servings', choices: [2] }],
    })
    const sent = answers()
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })
    await user.click(pill('Autre'))
    await user.type(within(question()).getByRole('textbox', { name: 'Combien de parts ?' }), '2,5{Enter}')

    expect(await within(question()).findByRole('alert')).toHaveTextContent('Entre 1 et 20 parts.')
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
    await user.type(within(question()).getByRole('textbox', { name: 'Quelle quantité ?' }), '3')
    await user.type(
      within(question()).getByRole('textbox', {
        name: 'Quelle unité ? (facultatif)',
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
    expect(sent.map(({ body }) => body)).toEqual([{ force: false }])
    expect(sent[0]!.headers.get('If-Match')).toBe('"v3"')
    expect(sent[0]!.headers.get('Idempotency-Key')).toMatch(/^"[0-9a-f-]{36}"$/)
    expect(screen.getByText('Gardée')).toBeInTheDocument()
    await waitFor(() => expect(said.parentElement).toHaveFocus())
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
    expect(sent.map(({ body }) => body)).toEqual([{ force: true }])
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
  ])('un brouillon qui a bougé avant la garde (%i %s) : Popote le dit et le relit', async (status, code) => {
    const api = fakeApi(DONE, GRATIN)
    keeps(refusal(status, code))
    const { user } = mount()
    await screen.findByRole('heading', { level: 1 })

    await user.click(screen.getByRole('button', { name: 'Garder la recette' }))

    await waitFor(() => expect(read(bubble())).toBe('Ça a bougé entre-temps. Voici où on en est.'))
    expect(api.reads()).toBe(2)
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
})
