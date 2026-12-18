import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FridgeBubble, FridgeView } from '../api/ressources/fridge'
import { creeRouteur } from '../router'
import { etats } from '../textes/etats'
import { fridge as texts } from '../textes/fridge'
import { today } from '../textes/today'
import { week as weekTexts } from '../textes/week'
import { verifieAxe } from '../test/axe'
import { dish, door, fridgeView, portionIds, product, SAM, TODAY } from '../test/fridge'
import { todayState } from '../test/today'
import { DESKTOP, setViewport } from '../test/viewport'
import { day, other, week } from '../test/week'
import { MotionProvider } from '../ui/MotionProvider'

// L'écran Frigo sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
const API = 'http://localhost:3000/api/v1'
const ME = { id: SAM, email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(ME))))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

/** Répond `view` à chaque lecture ; rend les paramètres `arrival` reçus, lecture après lecture. */
function answers(view: FridgeView) {
  const arrivals: (string | null)[] = []
  serveur.use(
    http.get(`${API}/me/fridge`, ({ request }) => {
      arrivals.push(new URL(request.url).searchParams.get('arrival'))
      return HttpResponse.json(view)
    }),
  )
  return arrivals
}

function mount(path = '/frigo', { reducedMotion = true } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [path] }) })
  return render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider reduit={reducedMotion}>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
// La racine a ses propres régions `status` (réseau, annonces) : la bulle est celle qui est dans `.bulle`.
const bubbleRegion = () => screen.getAllByRole('status').find((region) => region.closest('.bulle') !== null)!
const bubbleText = () => plain(bubbleRegion().textContent)
const tab = (name: string) => screen.getByRole('tab', { name })
const panel = () => screen.getByRole('tabpanel')
/** Ce qu'un lecteur d'écran lit d'une étagère, élément après élément (le dessin de chaque élément lui est caché). */
const shelf = (name: string) =>
  within(within(panel()).getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => plain(item.querySelector('.sr-seul')?.textContent ?? null))
const doorOf = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-door]')

async function shows(view: FridgeView, path?: string, options?: { reducedMotion?: boolean }) {
  const arrivals = answers(view)
  const rendu = mount(path, options)
  await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
  return { arrivals, ...rendu }
}

describe('l’écran Frigo : la bulle et la porte (§ 8)', () => {
  it('dit la chose à faire que l’API a choisie, son plat en gras', async () => {
    await shows(fridgeView({ bubble: { kind: 'discard', dish_id: 'd1', portion_ids: portionIds(2), dish_short_name: 'lasagnes', due_on: '2026-11-14', origin: 'fridge', taken_out_on: null } }))
    expect(bubbleText()).toBe('2 parts de lasagnes périmées depuis le 14 novembre : à jeter.')
    expect(screen.getByText('2 parts de lasagnes').tagName).toBe('STRONG')
  })

  it('la porte et la bulle disent le même nombre de parts', async () => {
    await shows(fridgeView({ door: door({ portions: 25, dishes: 4 }) }))
    expect(bubbleText()).toBe('25 parts en réserve. Rien à jeter !')
    expect(plain(screen.getByText(/^Sur la porte/).textContent)).toBe('Sur la porte : 25 parts, 4 plats')
  })

  it('arrivé par le rappel « À sortir », l’écran le dit à l’API, et la bulle répond « Rien à sortir. »', async () => {
    const { arrivals } = await shows(fridgeView({ bubble: { kind: 'nothing_to_take_out' } }), '/frigo?depuis=rappel-a-sortir')
    expect(arrivals).toEqual(['take_out_reminder'])
    expect(bubbleText()).toBe('22 parts en réserve. Rien à sortir.')
  })

  it('arrivé autrement, l’écran ne dit rien de son arrivée', async () => {
    const { arrivals } = await shows(fridgeView(), '/frigo?depuis=ailleurs')
    expect(arrivals).toEqual([null])
  })

  it('la porte s’ouvre toute seule à l’arrivée, et reste ouverte d’un onglet à l’autre', async () => {
    const { container } = await shows(fridgeView(), '/frigo', { reducedMotion: false })
    expect(doorOf(container)?.dataset.open).toBe('false')
    await waitFor(() => expect(doorOf(container)?.dataset.open).toBe('true'), { timeout: 3000 })
    await userEvent.click(tab(texts.place.freezer))
    await userEvent.click(tab(texts.place.fridge))
    expect(doorOf(container)?.dataset.open).toBe('true')
  })

  it('avec le mouvement réduit, la porte est ouverte d’emblée', async () => {
    const { container } = await shows(fridgeView(), '/frigo', { reducedMotion: true })
    expect(doorOf(container)?.dataset.open).toBe('true')
  })
})

describe('l’écran Frigo : les onglets (§ 8, § 16)', () => {
  it('trois onglets, le frigo d’abord ; les flèches, Début et Fin passent de l’un à l’autre, en boucle', async () => {
    await shows(fridgeView())
    const user = userEvent.setup()
    expect(screen.getByRole('tablist', { name: texts.places })).toBeTruthy()
    expect(screen.getAllByRole('tab').map((element) => element.textContent)).toEqual(['Frigo', 'Congélateur', 'Placard'])
    expect(tab('Frigo').getAttribute('aria-selected')).toBe('true')
    // Un seul onglet dans l'ordre du clavier : celui qui est choisi.
    expect(screen.getAllByRole('tab').map((element) => element.tabIndex)).toEqual([0, -1, -1])
    tab('Frigo').focus()
    await user.keyboard('{ArrowRight}')
    expect(tab('Congélateur')).toHaveFocus()
    expect(tab('Congélateur').getAttribute('aria-selected')).toBe('true')
    expect(panel().getAttribute('aria-labelledby')).toBe(tab('Congélateur').id)
    await user.keyboard('{End}')
    expect(tab('Placard')).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(tab('Frigo')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(tab('Placard')).toHaveFocus()
    await user.keyboard('{Home}')
    expect(tab('Frigo').getAttribute('aria-selected')).toBe('true')
  })

  it('le frigo : ses plats dans l’ordre de l’API, avec leur urgence et leurs étiquettes, puis ses produits', async () => {
    await shows(
      fridgeView({
        fridge: {
          dishes: [
            dish('lasagnes', { portions: 0, urgency: { code: 'to_discard', since: day(-1) }, to_discard: 2 }),
            dish('gratin', { portions: 1, urgency: { code: 'eat_today' } }),
            dish('chili', { take_out: null }),
          ],
          products: [product('Épinards', { quantity: 800, unit: 'g' }), product('Skyr', { quantity: 3, unit: 'pots', to_check: true })],
        },
      }),
    )
    // Les parts d'un plat ne comptent que les bonnes (le contrat) : un plat qui n'a plus que des parts à jeter le dit une fois.
    expect(shelf(texts.dishes)).toEqual(['lasagnes, 2 parts à jeter', 'gratin, 1 part, à manger aujourd’hui', 'chili, 4 parts, encore 4 jours'])
    const drawn = within(panel()).getByRole('link', { name: /^lasagnes/ }).querySelector('[aria-hidden="true"]')!
    expect([...drawn.querySelectorAll('span')].filter((part) => part.children.length === 0).map((part) => part.textContent)).toEqual(['l', 'lasagnes', '2 parts à jeter'])
    expect(shelf(texts.products)).toEqual(['Épinards 800 g', 'Skyr 3 pots, à vérifier'])
  })

  it('le congélateur : ses plats, la date avant laquelle les manger et le soir où les sortir', async () => {
    await shows(fridgeView({ freezer: { dishes: [dish('curry', { urgency: { code: 'freezer_until', until: '2027-02-13' }, take_out: { count: 2, day: day(1) } })] } }))
    await userEvent.click(tab('Congélateur'))
    expect(shelf(texts.dishes)).toEqual(['curry, 4 parts, avant le 13 février, 2 à sortir demain soir'])
  })

  it('le placard : ses produits seulement', async () => {
    await shows(fridgeView({ pantry: [product('Riz', { quantity: 1, unit: 'kg' }), product('Huile d’olive')] }))
    await userEvent.click(tab('Placard'))
    expect(shelf(texts.products)).toEqual(['Riz 1 kg', 'Huile d’olive'])
    expect(within(panel()).queryByRole('list', { name: texts.dishes })).toBeNull()
  })

  it('un onglet vide le dit, une étagère vide ne se montre pas', async () => {
    await shows(fridgeView({ fridge: { products: [product('Beurre')] } }))
    expect(within(panel()).queryByRole('list', { name: texts.dishes })).toBeNull()
    await userEvent.click(tab('Congélateur'))
    expect(plain(panel().textContent)).toContain('Rien au congélateur.')
    expect(within(panel()).getByText('Rien au congélateur.').tagName).toBe('STRONG')
    await userEvent.click(tab('Placard'))
    expect(plain(panel().textContent)).toContain('Rien au placard.')
  })

  it('mène à la semaine', async () => {
    await shows(fridgeView())
    expect(screen.getByRole('link', { name: texts.seeWeek }).getAttribute('href')).toBe('/semaine')
  })
})

describe('l’écran Frigo : avant la réponse et en panne (§ 16)', () => {
  it('pose l’en-tête, les onglets, Popote et des formes vides avant la réponse, sans un plat ni « Vide »', async () => {
    let release = () => {}
    serveur.use(http.get(`${API}/me/fridge`, () => new Promise<Response>((resolve) => (release = () => resolve(HttpResponse.json(fridgeView()))))))
    mount()
    expect(await screen.findByRole('heading', { level: 1, name: texts.heading })).toBeTruthy()
    await waitFor(() => expect(bubbleText()).toBe(texts.loading))
    expect(screen.getAllByRole('tab')).toHaveLength(3)
    expect(screen.queryByText(/Vide|Rien au/)).toBeNull()
    expect(document.querySelectorAll('.squelette').length).toBeGreaterThan(0)
    release()
    await waitFor(() => expect(bubbleText()).toBe('22 parts en réserve. Rien à jeter !'))
  })

  it('une lecture en échec ne se montre jamais comme un frigo vide : « Réessayer » relit', async () => {
    let reads = 0
    serveur.use(
      http.get(`${API}/me/fridge`, () => {
        reads += 1
        return reads === 1
          ? HttpResponse.json({ title: 'x' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })
          : HttpResponse.json(fridgeView())
      }),
    )
    mount()
    const retry = await screen.findByRole('button', { name: etats.reessayer })
    expect(screen.queryByText(/Vide|Rien au/)).toBeNull()
    await userEvent.click(retry)
    await waitFor(() => expect(bubbleText()).toBe('22 parts en réserve. Rien à jeter !'))
    expect(reads).toBe(2)
  })

  it.each(['Frigo', 'Congélateur', 'Placard'])('passe axe, onglet %s', async (name) => {
    const { container } = await shows(
      fridgeView({
        fridge: { dishes: [dish('lasagnes', { to_discard: 1, urgency: { code: 'to_discard', since: day(-1) } })], products: [product('Skyr', { to_check: true })] },
        freezer: { dishes: [dish('curry', { urgency: { code: 'finish_within', days: 1 }, take_out: { count: 2, day: day(1) } })] },
        pantry: [product('Riz')],
      }),
    )
    await userEvent.click(tab(name))
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('l’écran Frigo : les boutons de la bulle (§ 4.4, § 8)', () => {
  const CURRY = '00000000-0000-4000-8000-0000000000c1'
  const LASAGNES = '00000000-0000-4000-8000-0000000000c2'
  const TAKE_OUT: FridgeBubble = { kind: 'take_out', dish_id: CURRY, dish_short_name: 'curry', portion_ids: portionIds(2), for: { day: day(1), meal: 'lunch' } }
  const DISCARD: FridgeBubble = { kind: 'discard', dish_id: LASAGNES, dish_short_name: 'lasagnes', portion_ids: portionIds(1), due_on: day(-1), origin: 'fridge', taken_out_on: null }
  const ASK_EATEN: FridgeBubble = {
    kind: 'ask_eaten',
    dish_id: LASAGNES,
    dish_short_name: 'lasagnes',
    portion_ids: portionIds(1),
    meal: { day: day(-4), meal: 'dinner' },
    person_id: SAM,
    slot_version: 3,
  }
  const ASK_FATE: FridgeBubble = {
    kind: 'ask_fate',
    dish_id: LASAGNES,
    dish_short_name: 'lasagnes',
    portion_ids: portionIds(1),
    portion_version: 4,
    meal: { day: day(-1), meal: 'lunch' },
    person_id: SAM,
    noted: 'eaten_other',
    freeze: 'yes',
    freeze_refusal: null,
  }
  const EAT_TODAY: FridgeBubble = { kind: 'eat_today', dish_id: LASAGNES, dish_short_name: 'gratin', portion_ids: portionIds(1) }
  const AFTER = fridgeView({ bubble: { kind: 'all_fresh' }, door: door({ portions: 21 }) })

  type Post = { path: string; body: unknown; key: string | null }
  const problem = (status: number, body: object) => HttpResponse.json({ title: 'x', status, ...body }, { status, headers: { 'Content-Type': 'application/problem+json' } })

  /**
   * Le frigo montre `bubble`, puis `AFTER` dès qu'une écriture a abouti. Chaque route répond par défaut comme le serveur quand tout va
   * bien ; `routes` en remplace une.
   */
  function fridgeApi(bubble: FridgeBubble, routes: Partial<Record<'resolve' | 'cancel' | 'answer' | 'fate' | 'change', () => Response>> = {}) {
    const posts: Post[] = []
    let shown = fridgeView({ bubble })
    const written = (path: string, ok: (body: never) => Response, replaced?: () => Response) => async ({ request }: { request: Request }) => {
      const body = await request.json().catch(() => null)
      posts.push({ path, body, key: request.headers.get('Idempotency-Key') })
      const response = replaced ? replaced() : ok(body as never)
      if (response.ok) shown = AFTER
      return response
    }
    const patch = { chore: null, worlds: { fridge: { state: 'ok', portions: 21, dishes: 3, to_take_out: 0, to_discard: 0, single_dish: null } }, outcome: 'done' }
    const weekPatch = { days: [], bubble: { kind: 'all_set', next: null, covered_until: null }, fresh: { count: 0, cursor: null } }
    serveur.use(
      http.get(`${API}/me/fridge`, () => HttpResponse.json(shown)),
      http.get(`${API}/me/today`, () => HttpResponse.json(todayState({ day: TODAY, meal: 'dinner' }))),
      http.get(`${API}/me/week`, () => HttpResponse.json(week({ meals: { 0: { dinner: [{ people: [SAM], state: 'planned', plan: other('Resto') }] } } }))),
      http.post(
        `${API}/me/chore-resolutions`,
        written('resolve', ({ portion_ids }: { portion_ids: string[] }) => HttpResponse.json({ resolved: portion_ids.length, skipped: 0, resolution_id: 'r1', undo_until: '2026-11-15T19:00:30Z', patch }), routes.resolve),
      ),
      http.post(
        `${API}/me/chore-resolutions/r1/cancellations`,
        written('cancel', () => HttpResponse.json({ restored: 1, patch: { chore: null, worlds: patch.worlds } }), routes.cancel),
      ),
      http.post(`${API}/catch-up-answers`, written('answer', () => HttpResponse.json({ outcome: 'done', day_complete: true, release_offer: null, week_patch: weekPatch }), routes.answer)),
      http.post(`${API}/parts/:portion_id/fates`, async (info) => {
        const portionId = String(info.params.portion_id)
        return written(`fate ${portionId}`, () => HttpResponse.json({ outcome: 'done', offer: null, week_patch: weekPatch }), routes.fate)(info)
      }),
      http.post(
        `${API}/meal-changes`,
        written('change', () => HttpResponse.json({ outcome: 'done', meals: [], consequences: [], week_patch: weekPatch }), routes.change),
      ),
    )
    return posts
  }

  /** Monte l'écran sur le frigo que sert `fridgeApi`, sans remplacer ses routes. */
  const opens = async () => {
    mount()
    await waitFor(() => expect(bubbleText()).not.toBe(texts.loading))
  }
  const bubbleButtons = () =>
    within(bubbleRegion().parentElement!)
      .queryAllByRole('button')
      .map((button) => plain(button.textContent))
  const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
  const says = (text: string) => waitFor(() => expect(bubbleText()).toBe(text))

  it('« Je les sors » sort les parts du plat ; Popote le dit avec le repas, et « Annuler » s’offre', async () => {
    const posts = fridgeApi(TAKE_OUT)
    await opens()
    expect(bubbleButtons()).toEqual(['Je les sors'])

    await press('Je les sors')

    await says('2 parts sorties ! Prêtes pour demain midi.')
    expect(posts).toEqual([{ path: 'resolve', body: { kind: 'take_out', portion_ids: TAKE_OUT.portion_ids, confirmed_not_eaten: false }, key: expect.stringMatching(/^".+"$/) }])
    expect(screen.getByRole('button', { name: 'Annuler la sortie' })).toHaveTextContent('Annuler')
  })

  it('« Jeté » jette les parts à jeter ; « Annuler » les rend, par l’identifiant du règlement', async () => {
    const posts = fridgeApi(DISCARD)
    await opens()
    expect(bubbleButtons()).toEqual(['Jeté'])

    await press('Jeté')
    await says('Merci ! Frigo propre.')
    await press('Annuler le jet')

    await says('C’est annulé.')
    expect(posts.map(({ path, body }) => [path, body])).toEqual([
      ['resolve', { kind: 'discard', portion_ids: DISCARD.portion_ids, confirmed_not_eaten: false }],
      ['cancel', null],
    ])
    expect(new Set(posts.map(({ key }) => key)).size).toBe(2)
  })

  it('« Jeté » quand une autre part reste à jeter : « Merci ! » seul, le frigo n’est pas encore propre', async () => {
    const leftToDiscard = { chore: null, worlds: { fridge: { state: 'to_discard', portions: 21, dishes: 3, to_take_out: 0, to_discard: 1, single_dish: null } }, outcome: 'done' }
    fridgeApi(DISCARD, {
      resolve: () => HttpResponse.json({ resolved: 1, skipped: 0, resolution_id: 'r1', undo_until: '2026-11-15T19:00:30Z', patch: leftToDiscard }),
    })
    await opens()

    await press('Jeté')

    await says('Merci !')
    expect(screen.getByRole('button', { name: 'Annuler le jet' })).toHaveTextContent('Annuler')
  })

  it('« Annuler » reste offert 6 secondes, pas plus ; la bulle revient ensuite à ce que dit le frigo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      fridgeApi(DISCARD)
      await opens()
      await press('Jeté')
      await says('Merci ! Frigo propre.')

      act(() => void vi.advanceTimersByTime(5_000))
      expect(screen.getByRole('button', { name: 'Annuler le jet' })).toBeInTheDocument()
      act(() => void vi.advanceTimersByTime(1_100))
      expect(screen.queryByRole('button', { name: 'Annuler le jet' })).toBeNull()
      await says('21 parts en réserve. Rien à jeter !')
    } finally {
      vi.useRealTimers()
    }
  })

  it('« Annuler » trop tard : le serveur le refuse, Popote le dit', async () => {
    fridgeApi(DISCARD, { cancel: () => problem(409, { code: 'annulation_trop_tard', today: { chore: null, worlds: {} } }) })
    await opens()
    await press('Jeté')
    await press('Annuler le jet')
    await says('Oups, ça n’a pas marché.')
    expect(screen.queryByRole('button', { name: 'Annuler le jet' })).toBeNull()
  })

  it('un double appui sur « Jeté » ne jette qu’une fois', async () => {
    const posts = fridgeApi(DISCARD)
    await opens()
    const discard = screen.getByRole('button', { name: 'Jeté' })
    // Deux appuis dans la même tâche, avant que React ne rende le premier.
    act(() => {
      discard.click()
      discard.click()
    })
    await says('Merci ! Frigo propre.')
    expect(posts).toHaveLength(1)
  })

  it('« Tu l’as mangée mercredi soir ? » : « Oui » ouvre le rattrapage de ce repas, avec cette part ; noté, le frigo se relit', async () => {
    const posts = fridgeApi(ASK_EATEN)
    const reads: (string | null)[] = []
    const planned = { day: day(-4), meal: 'dinner', slot_version: 3, kind: 'planned_portion', other_label: null }
    const portion = { portion_id: ASK_EATEN.portion_ids[0], version: 2, to_discard: true, still_there: true }
    serveur.use(
      http.get(`${API}/me/catch-up`, ({ request }) => {
        reads.push(new URL(request.url).searchParams.get('for_person_id'))
        return HttpResponse.json({ meals: [{ ...planned, dish: { dish_id: LASAGNES, short_name: 'lasagnes', image_id: null }, portion }] })
      }),
    )
    const user = userEvent.setup()
    await opens()
    expect(bubbleText()).toBe('Tu l’as mangée mercredi soir ? Ta part de lasagnes est à jeter.')
    expect(bubbleButtons()).toEqual(['Oui', 'Non'])

    await user.click(screen.getByRole('button', { name: 'Oui' }))

    const sheet = await screen.findByRole('dialog')
    expect(plain((await within(sheet).findByRole('heading', { level: 3 })).textContent)).toBe('Mercredi soir : tu avais prévu une part de lasagnes : mangée ?')
    expect(reads).toEqual([SAM])
    expect(posts).toEqual([])

    await user.click(within(sheet).getByRole('button', { name: weekTexts.catchUp.eaten }))

    await says('21 parts en réserve. Rien à jeter !')
    expect(posts).toEqual([
      {
        path: 'answer',
        body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), person_id: SAM, day: day(-4), meal: 'dinner', answer: 'eaten_planned', slot_version: 3 },
        key: expect.stringMatching(/^".+"$/),
      },
    ])
  })

  it('« Tu l’as mangée mercredi soir ? » : « Non » la jette, en disant qu’elle n’a pas été mangée, et « Annuler » s’offre', async () => {
    const posts = fridgeApi(ASK_EATEN)
    await opens()

    await press('Non')

    await says('Merci ! Frigo propre.')
    expect(posts.map(({ path, body }) => [path, body])).toEqual([['resolve', { kind: 'discard', portion_ids: ASK_EATEN.portion_ids, confirmed_not_eaten: true }]])
    expect(screen.getByRole('button', { name: 'Annuler le jet' })).toBeInTheDocument()
  })

  it.each<[string, 'fridge' | 'freezer' | 'trash', string]>([
    ['Au frigo', 'fridge', 'Ta part de lasagnes reste au frigo.'],
    ['Au congélateur', 'freezer', 'Une part au congélateur.'],
    ['À la poubelle', 'trash', 'Merci ! Frigo propre.'],
  ])('« Et ta part de lasagnes ? » : « %s » le dit à l’API, à la version lue de la part', async (button, fate, phrase) => {
    const posts = fridgeApi(ASK_FATE)
    await opens()
    expect(bubbleButtons()).toEqual(['Au frigo', 'Au congélateur', 'À la poubelle'])

    await press(button)

    await says(phrase)
    expect(posts).toEqual([{ path: `fate ${ASK_FATE.portion_ids[0]}`, body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), fate, version: 4 }, key: expect.stringMatching(/^".+"$/) }])
  })

  it('« Au congélateur » reste affiché, éteint, avec sa raison écrite, quand la part ne se recongèle pas', async () => {
    const thawed: FridgeBubble = { ...ASK_FATE, freeze: 'no', freeze_refusal: 'taken_out' }
    const posts = fridgeApi(thawed)
    await opens()

    const freezer = screen.getByRole('button', { name: 'Au congélateur' })
    expect(freezer).toBeDisabled()
    expect(screen.getByText('Elle a déjà été décongelée : elle ne se recongèle pas.')).toBeInTheDocument()
    await userEvent.click(freezer)
    expect(posts).toEqual([])
  })

  it('« Au frigo » avec un repas vide avant sa date : « Je te la mets demain midi ? », « Oui » l’y pose, à la version lue de la case', async () => {
    const offer = { day: day(1), meal: 'lunch', person_id: SAM, portion_id: ASK_FATE.portion_ids[0], slot_version: 2 }
    const weekPatch = { days: [], bubble: { kind: 'all_set', next: null, covered_until: null }, fresh: { count: 0, cursor: null } }
    const posts = fridgeApi(ASK_FATE, { fate: () => HttpResponse.json({ outcome: 'done', offer, week_patch: weekPatch }) })
    await opens()

    await press('Au frigo')
    await says('Je te la mets demain midi ?')
    expect(bubbleButtons()).toEqual(['Oui', 'Non'])
    await press('Oui')

    await says('Lasagnes demain midi.')
    expect(posts[1]).toEqual({
      path: 'change',
      body: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        day: day(1),
        meal: 'lunch',
        persons: [{ person_id: SAM, slot_version: 2, plan: { kind: 'portion', dish_id: LASAGNES, portion_id: offer.portion_id } }],
      },
      key: expect.stringMatching(/^".+"$/),
    })
  })

  it('« Je te la mets demain midi ? » : « Non » la laisse libre, sans rien écrire', async () => {
    const offer = { day: day(1), meal: 'lunch', person_id: SAM, portion_id: ASK_FATE.portion_ids[0], slot_version: 2 }
    const weekPatch = { days: [], bubble: { kind: 'all_set', next: null, covered_until: null }, fresh: { count: 0, cursor: null } }
    const posts = fridgeApi(ASK_FATE, { fate: () => HttpResponse.json({ outcome: 'done', offer, week_patch: weekPatch }) })
    await opens()
    await press('Au frigo')
    await says('Je te la mets demain midi ?')

    await press('Non')

    await says('21 parts en réserve. Rien à jeter !')
    expect(posts).toHaveLength(1)
  })

  it('« Je la mange ce soir » prévoit la part sur le repas qu’« Aujourd’hui » montre, à la version lue de ma case', async () => {
    const posts = fridgeApi(EAT_TODAY)
    await opens()
    expect(await screen.findByRole('button', { name: 'Je la mange ce soir' })).toBeInTheDocument()

    await press('Je la mange ce soir')

    await says('Gratin ce soir.')
    expect(posts).toEqual([
      {
        path: 'change',
        body: {
          id: expect.stringMatching(/^[0-9a-f-]{36}$/),
          day: TODAY,
          meal: 'dinner',
          persons: [{ person_id: SAM, slot_version: 1, plan: { kind: 'portion', dish_id: LASAGNES, portion_id: EAT_TODAY.portion_ids[0] } }],
        },
        key: expect.stringMatching(/^".+"$/),
      },
    ])
  })

  it.each([['eaten'], ['eaten_other'], ['nothing_eaten']] as const)('mon soir est déjà noté (%s) : Popote le dit, sans « Je la mange ce soir » qui serait refusé', async (state) => {
    const posts = fridgeApi(EAT_TODAY)
    serveur.use(http.get(`${API}/me/week`, () => HttpResponse.json(week({ meals: { 0: { dinner: [{ people: [SAM], state, plan: other('Resto') }] } } }))))
    await opens()

    expect(await screen.findByText('Ton soir est déjà noté.')).toBeInTheDocument()
    expect(bubbleButtons()).toEqual([])
    expect(posts).toEqual([])
  })

  it('le midi, le bouton suit le repas montré : « Je la mange ce midi »', async () => {
    fridgeApi(EAT_TODAY)
    serveur.use(http.get(`${API}/me/today`, () => HttpResponse.json(todayState({ day: TODAY, meal: 'lunch' }))))
    await opens()
    expect(await screen.findByRole('button', { name: 'Je la mange ce midi' })).toBeInTheDocument()
  })

  it('les parts ont changé entre-temps : rien n’est fait, Popote le dit, et le frigo se relit', async () => {
    let reads = 0
    fridgeApi(ASK_FATE, { fate: () => problem(409, { code: 'parts_changees', dish: null }) })
    serveur.use(
      http.get(`${API}/me/fridge`, () => {
        reads += 1
        return HttpResponse.json(reads === 1 ? fridgeView({ bubble: ASK_FATE }) : AFTER)
      }),
    )
    await opens()

    await press('À la poubelle')

    await says('Ça a changé. Rien n’est fait.')
    await waitFor(() => expect(reads).toBe(2))
  })

  it('sans réponse du serveur : « Pas sûr que ce soit noté. », et « Réessayer » rejoue la même écriture, même clé', async () => {
    let calls = 0
    const posts = fridgeApi(TAKE_OUT, {
      resolve: () => {
        calls += 1
        return calls === 1
          ? problem(409, { code: 'requete_en_cours' })
          : HttpResponse.json({ resolved: 2, skipped: 0, resolution_id: 'r1', undo_until: null, patch: { chore: null, worlds: {}, outcome: 'done' } })
      },
    })
    await opens()

    await press('Je les sors')
    expect(await screen.findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    await press('Réessayer')

    await says('2 parts sorties ! Prêtes pour demain midi.')
    expect(posts).toHaveLength(2)
    expect(posts[1]).toEqual(posts[0])
  })

  it('la part ne se congèle plus quand le serveur le vérifie : Popote dit pourquoi, rien n’est fait', async () => {
    const unsure: FridgeBubble = { ...ASK_FATE, freeze: 'check' }
    fridgeApi(unsure, { fate: () => problem(409, { code: 'part_non_eligible', dish: null, parts: [{ portion_id: unsure.portion_ids[0], reason: 'freeze_too_late' }] }) })
    await opens()

    await press('Au congélateur')

    await says('Trop tard pour la congeler.')
    expect(bubbleButtons()).toEqual([])
  })

  it('refusé sans raison à dire : « Pas noté. », et la bulle revient à sa question', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      fridgeApi(ASK_EATEN, { resolve: () => problem(422, { code: 'donnees_invalides' }) })
      await opens()

      await press('Non')
      await says('Pas noté.')
      act(() => void vi.advanceTimersByTime(2_400))

      await says('Tu l’as mangée mercredi soir ? Ta part de lasagnes est à jeter.')
      expect(bubbleButtons()).toEqual(['Oui', 'Non'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('le focus va sur la bulle, qui dit la suite', async () => {
    fridgeApi(DISCARD)
    await opens()
    await press('Jeté')
    await says('Merci ! Frigo propre.')
    expect(bubbleRegion()).toHaveFocus()
  })

  it('rien à faire : pas de bouton', async () => {
    fridgeApi({ kind: 'all_fresh' })
    await opens()
    expect(bubbleButtons()).toEqual([])
  })
})

describe('l’écran Frigo sur PC (§ 12)', () => {
  const full = () =>
    fridgeView({
      fridge: { dishes: [dish('lasagnes', { to_discard: 1, urgency: { code: 'to_discard', since: day(-1) } })], products: [product('Skyr', { to_check: true })] },
      freezer: { dishes: [dish('curry', { urgency: { code: 'freezer_until', until: '2027-02-13' } })] },
      pantry: [product('Riz', { quantity: 1, unit: 'kg' })],
    })
  /** Ce qu'un lecteur d'écran lit d'une étagère d'une colonne. */
  const columnShelf = (column: string, name: string) =>
    within(within(screen.getByRole('region', { name: column })).getByRole('list', { name }))
      .getAllByRole('listitem')
      .map((item) => plain(item.querySelector('.sr-seul')?.textContent ?? null))

  it.each([900, DESKTOP.width])('à %i px, les trois coins s’ouvrent côte à côte, chacun sous son titre, sans onglets', async (width) => {
    setViewport({ ...DESKTOP, width })
    const { container } = await shows(full())
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('tabpanel')).toBeNull()
    expect(screen.getAllByRole('region', { name: /^(Frigo|Congélateur|Placard)$/ }).map((region) => region.getAttribute('aria-labelledby'))).toEqual(
      ['Frigo', 'Congélateur', 'Placard'].map((name) => screen.getByRole('heading', { level: 2, name }).id),
    )
    expect(columnShelf('Frigo', texts.dishes)).toEqual(['lasagnes, 4 parts, à jeter, 1 à jeter'])
    expect(columnShelf('Congélateur', texts.dishes)).toEqual(['curry, 4 parts, avant le 13 février'])
    expect(columnShelf('Placard', texts.products)).toEqual(['Riz 1 kg'])
    expect(await verifieAxe(container)).toEqual([])
  })

  it('à 899 px, le frigo garde ses onglets de téléphone', async () => {
    setViewport({ ...DESKTOP, width: 899 })
    await shows(full())
    expect(screen.getAllByRole('tab')).toHaveLength(3)
    expect(screen.queryByRole('region', { name: 'Congélateur' })).toBeNull()
  })

  it('avant la réponse, chaque colonne pose son titre et ses formes vides', async () => {
    setViewport(DESKTOP)
    serveur.use(http.get(`${API}/me/fridge`, () => new Promise<Response>(() => {})))
    mount()
    await waitFor(() => expect(bubbleText()).toBe(texts.loading))
    // Sur PC, la colonne de Popote, à droite de chaque écran, pose aussi son titre.
    const popote = screen.getByRole('region', { name: today.popote.column.name })
    const headings = screen.getAllByRole('heading', { level: 2 }).filter((heading) => !popote.contains(heading))
    expect(headings.map((heading) => heading.textContent)).toEqual(['Frigo', 'Congélateur', 'Placard'])
    expect(screen.getAllByRole('region', { name: /^(Frigo|Congélateur|Placard)$/ }).every((region) => region.querySelector('.squelette') !== null)).toBe(true)
  })
})
