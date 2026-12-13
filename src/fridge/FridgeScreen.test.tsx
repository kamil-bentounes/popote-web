import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FridgeView } from '../api/ressources/fridge'
import { creeRouteur } from '../router'
import { etats } from '../textes/etats'
import { fridge as texts } from '../textes/fridge'
import { verifieAxe } from '../test/axe'
import { dish, door, fridgeView, portionIds, product, SAM } from '../test/fridge'
import { day } from '../test/week'
import { DESKTOP, setViewport } from '../test/viewport'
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
const bubbleText = () => plain(screen.getAllByRole('status').find((region) => region.closest('.bulle') !== null)?.textContent ?? null)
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
    expect(bubbleText()).toBe('25 parts au frais. Rien à jeter !')
    expect(plain(screen.getByText(/^Sur la porte/).textContent)).toBe('Sur la porte : 25 parts, 4 plats')
  })

  it('arrivé par le rappel « À sortir », l’écran le dit à l’API, et la bulle répond « Rien à sortir. »', async () => {
    const { arrivals } = await shows(fridgeView({ bubble: { kind: 'nothing_to_take_out' } }), '/frigo?depuis=rappel-a-sortir')
    expect(arrivals).toEqual(['take_out_reminder'])
    expect(bubbleText()).toBe('22 parts au frais. Rien à sortir.')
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
            dish('lasagnes', { portions: 2, urgency: { code: 'to_discard', since: day(-1) }, to_discard: 2 }),
            dish('gratin', { portions: 1, urgency: { code: 'eat_today' } }),
            dish('chili', { take_out: null }),
          ],
          products: [product('Épinards', { quantity: 800, unit: 'g' }), product('Skyr', { quantity: 3, unit: 'pots', to_check: true })],
        },
      }),
    )
    expect(shelf(texts.dishes)).toEqual(['lasagnes, 2 parts, à jeter, 2 à jeter', 'gratin, 1 part, à manger aujourd’hui', 'chili, 4 parts, encore 4 jours'])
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
    await waitFor(() => expect(bubbleText()).toBe('22 parts au frais. Rien à jeter !'))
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
    await waitFor(() => expect(bubbleText()).toBe('22 parts au frais. Rien à jeter !'))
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
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Frigo', 'Congélateur', 'Placard'])
    expect(screen.getAllByRole('region', { name: /^(Frigo|Congélateur|Placard)$/ }).every((region) => region.querySelector('.squelette') !== null)).toBe(true)
  })
})
