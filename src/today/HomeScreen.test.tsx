import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MealRow, Today } from '../api/ressources/today'
import { creeRouteur } from '../router'
import { budgetState } from '../test/budget'
import { verifieAxe } from '../test/axe'
import { todayState } from '../test/today'
import { MotionProvider } from '../ui/MotionProvider'

// L'accueil sur le VRAI arbre de routes et le vrai client : seul le réseau est simulé.
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const LASAGNES = { name: 'Lasagnes aux légumes', short_name: 'lasagnes', image_id: null, portion_id: '00000000-0000-4000-8000-0000000000d1' }
const ENTRY = { id: '00000000-0000-4000-8000-0000000000e1', version: 1, kind: 'meal' as const, estimated: false }

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() =>
  server.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState())),
  ),
)
afterEach(() => {
  server.resetHandlers()
  vi.useRealTimers()
})
afterAll(() => server.close())

const answers = (state: Today) => server.use(http.get(`${API}/me/today`, () => HttpResponse.json(state)))
const mealRow = (row: Partial<MealRow>): Partial<Today> => ({ meal_row: { ...todayState().meal_row, ...row } })

function mount(address = '/') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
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
  return { routeur, queryClient, ...rendu }
}

const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
// La racine a ses propres régions `status` (réseau, annonces) : la bulle est celle qui est dans `.bulle`.
const bubble = () => {
  const region = screen.queryAllByRole('status').find((candidate) => candidate.closest('.bulle') !== null)
  if (region === undefined) throw new Error('la bulle n’est pas encore là')
  return region
}
const bubbleText = () => plain(bubble().textContent)
const row = () => {
  const element = document.querySelector<HTMLElement>('[data-meal-row]')
  if (element === null) throw new Error('la ligne du repas n’est pas encore là')
  return element
}
const rowText = () => plain(row().textContent)

async function shows(state: Today, address = '/') {
  answers(state)
  const rendu = mount(address)
  await waitFor(() => expect(bubbleText()).not.toBe(''))
  return rendu
}

describe('l’accueil', () => {
  it('pose l’en-tête, la marmite et des formes vides avant la réponse, sans un mot de P1, puis les remplit', async () => {
    let answer: () => void = () => undefined
    const answered = new Promise<void>((resolve) => (answer = resolve))
    server.use(
      http.get(`${API}/me/today`, async () => {
        await answered
        return HttpResponse.json(todayState())
      }),
    )
    const { container } = mount()
    expect(await screen.findByRole('heading', { name: 'Aujourd’hui', level: 1 })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mon compte' })).toBeTruthy()
    expect(container.querySelector('.marmite')).not.toBeNull()
    expect(bubbleText()).toBe('')
    expect(row().querySelectorAll('.squelette').length).toBeGreaterThan(0)
    expect(rowText()).toBe('')
    expect(container.textContent).not.toMatch(/lasagnes|jours/i)
    answer()
    await waitFor(() => expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.'))
    expect(row().querySelectorAll('.squelette')).toHaveLength(0)
  })

  it('montre le soir de Sam (capture 08) : la série, la salutation, le plat prévu', async () => {
    const { container } = await shows(todayState())
    expect(document.title).toBe('Aujourd’hui · Popote')
    expect(plain(screen.getByText('7 jours').closest('p')!.textContent)).toBe('Série : 7 jours')
    expect(screen.getByRole('link', { name: 'Mon compte' }).getAttribute('href')).toBe('/compte')
    expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    expect(rowText()).toBe('LCe soirLasagnes aux légumes')
    await verifieAxe(container)
  })

  it('l’avatar porte le prénom que dit P1, pas le nom du compte', async () => {
    await shows(todayState({ person: { first_name: 'léa', color_slot: 1 } }))
    const avatar = screen.getByRole('img', { name: 'léa' })
    expect(avatar.textContent).toBe('L')
    expect(screen.getByRole('link', { name: 'Mon compte' }).contains(avatar)).toBe(true)
  })

  describe('la salutation (§ 4.2) vient du moment que dit P1', () => {
    it.each<[string, Partial<Today>, string]>([
      ['un plat est prévu, le midi', { greeting: 'daytime', meal: 'lunch', meal_row: { ...todayState().meal_row, dish: { ...LASAGNES, short_name: 'chili' } } }, 'Bonjour Sam ! Ce midi, c’est chili.'],
      ['un plat est prévu, le soir de jour (avant 18 h)', { greeting: 'daytime', meal: 'dinner' }, 'Bonjour Sam ! Ce soir, c’est lasagnes.'],
      ['rien n’est prévu', mealRow({ state: 'nothing_planned', dish: null }), 'Bonsoir Sam ! Rien au menu ce soir.'],
      ['rien n’est prévu, le midi', { greeting: 'daytime', meal: 'lunch', ...mealRow({ state: 'nothing_planned', dish: null }) }, 'Bonjour Sam ! Rien au menu ce midi.'],
      [
        'l’autre a déjà mangé le plat prévu',
        { person: { first_name: 'Léa', color_slot: 2 }, ...mealRow({ other_ate_planned: { first_name: 'Sam' } }) },
        'Bonsoir Léa ! Lasagnes ce soir. Sam a déjà mangé sa part.',
      ],
    ])('%s', async (_case, overrides, greeting) => {
      await shows(todayState(overrides))
      expect(bubbleText()).toBe(greeting)
    })
  })

  describe('la ligne du repas (§ 4.3), dans ses états de lecture', () => {
    it.each<[string, Partial<MealRow>, string]>([
      ['un plat est prévu', {}, 'LCe soirLasagnes aux légumes'],
      ['mangé', { state: 'eaten', last_entry: ENTRY }, 'LMangé !Mangé.Lasagnes aux légumes'],
      ['autre chose, estimé', { state: 'other_noted', dish: { ...LASAGNES, name: 'Kebab-frites', short_name: 'kebab', portion_id: null }, last_entry: { ...ENTRY, estimated: true } }, '≈Estimé.Kebab-frites'],
      ['autre chose, aux valeurs connues', { state: 'other_noted', dish: { ...LASAGNES, name: 'Kebab-frites', short_name: 'kebab', portion_id: null }, last_entry: ENTRY }, '≈Noté.Kebab-frites'],
      ['un dessert ajouté après le repas', { state: 'eaten', last_entry: { ...ENTRY, kind: 'addition' } }, 'LMangé !Ajouté.Lasagnes aux légumes'],
      ['rien de prévu', { state: 'nothing_planned', dish: null }, '?Ce soirRien de prévu'],
    ])('%s', async (_case, overrides, text) => {
      await shows(todayState(mealRow(overrides)))
      expect(rowText()).toBe(text)
    })

    it('un plat sans photo montre un carré de couleur à son initiale, caché des lecteurs d’écran', async () => {
      await shows(todayState(mealRow({ dish: { ...LASAGNES, name: 'épinards à la crème' } })))
      const square = row().querySelector('[data-dish-initial]')!
      expect(square.textContent).toBe('É')
      expect(square.closest('[aria-hidden="true"]')).not.toBeNull()
    })

    it('un nom très long tient sur deux lignes, coupé, et reste lisible en entier', async () => {
      const name = 'Lasagnes aux légumes du marché, sauce béchamel maison et gratin de trois fromages au four'
      await shows(todayState(mealRow({ dish: { ...LASAGNES, name } })))
      const title = screen.getByText(name)
      expect(title.className).toContain('line-clamp-2')
    })

    it('un nom de plat qui contient du HTML s’affiche tel quel, sans être interprété', async () => {
      const name = '<img src=x onerror=alert(1)>Lasagnes'
      const { container } = await shows(todayState(mealRow({ dish: { ...LASAGNES, name, short_name: '<b>lasagnes</b>' } })))
      expect(screen.getByText(name)).toBeTruthy()
      expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est <b>lasagnes</b>.')
      expect(container.querySelector('img, b')).toBeNull()
    })
  })

  describe('l’en-tête (§ 4.1)', () => {
    it('une série d’un jour se dit au singulier', async () => {
      await shows(todayState({ streak: { days: 1, counts_today: true } }))
      expect(screen.getByText('1 jour')).toBeTruthy()
    })

    it('une série à zéro laisse la place à la date de P1', async () => {
      await shows(todayState({ streak: { days: 0, counts_today: false } }))
      expect(screen.getByText('Vendredi 13 nov.')).toBeTruthy()
      expect(screen.queryByText(/jours?$/)).toBeNull()
    })

    it.each([
      [1, false],
      [2, true],
      [3, false],
    ])('la place %i dans le foyer donne la couleur du soleil et de l’avatar (rose et menthe : %s)', async (slot, second) => {
      const { container } = await shows(todayState({ person: { first_name: 'Sam', color_slot: slot } }))
      expect(container.querySelector('.soleil')!.classList.contains('soleil--rose')).toBe(second)
      expect(screen.getByRole('img', { name: 'Sam' }).classList.contains('avatar--menthe')).toBe(second)
    })
  })

  describe('le moment change pendant que l’écran est ouvert', () => {
    it('au retour sur la fenêtre, l’écran relit P1 : nouveau jour, nouveau repas, nouvelle salutation', async () => {
      await shows(todayState())
      answers(todayState({ day: '2026-11-14', meal: 'lunch', greeting: 'daytime', streak: { days: 0, counts_today: false }, ...mealRow({ dish: { ...LASAGNES, name: 'Chili sin carne', short_name: 'chili' } }) }))
      act(() => {
        focusManager.setFocused(false)
        focusManager.setFocused(true)
      })
      await waitFor(() => expect(bubbleText()).toBe('Bonjour Sam ! Ce midi, c’est chili.'))
      expect(rowText()).toBe('CCe midiChili sin carne')
      expect(screen.getByText('Samedi 14 nov.')).toBeTruthy()
      focusManager.setFocused(undefined)
    })

    it('sans rien toucher, l’écran relit P1 au bout d’une minute', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      await shows(todayState())
      answers(todayState({ greeting: 'daytime', meal: 'lunch', ...mealRow({ state: 'nothing_planned', dish: null }) }))
      await act(() => vi.advanceTimersByTimeAsync(59_000))
      expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
      await act(() => vi.advanceTimersByTimeAsync(1_500))
      await waitFor(() => expect(bubbleText()).toBe('Bonjour Sam ! Rien au menu ce midi.'))
    })
  })

  it('une première lecture en panne montre l’écran d’erreur, et « Réessayer » relit', async () => {
    let calls = 0
    server.use(
      http.get(`${API}/me/today`, () => {
        calls += 1
        return calls === 1
          ? HttpResponse.json({ title: 'x', code: 'base_indisponible' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })
          : HttpResponse.json(todayState())
      }),
    )
    mount()
    const retry = await screen.findByRole('button', { name: 'Réessayer' })
    await act(() => retry.click())
    await waitFor(() => expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.'))
  })

  it('une relecture en panne garde l’écran déjà lu', async () => {
    await shows(todayState())
    server.use(http.get(`${API}/me/today`, () => HttpResponse.json({ title: 'x' }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } })))
    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(bubbleText()).toBe('Bonsoir Sam ! Ce soir, c’est lasagnes.')
    focusManager.setFocused(undefined)
  })
})

describe('l’adresse de l’accueil', () => {
  it('est `/`, et un ancien lien `/accueil` y mène', async () => {
    answers(todayState())
    const { routeur } = mount('/accueil')
    await waitFor(() => expect(bubbleText()).not.toBe(''))
    expect(routeur.state.location.href).toBe('/')
  })
})
