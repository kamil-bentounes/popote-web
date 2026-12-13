import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { creeRouteur } from '../../router'
import { composants } from '../../textes/composants'
import { navigation } from '../../textes/navigation'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { MotionProvider } from '../../ui/MotionProvider'

const textes = settings.kitchen

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const SKYR = '11111111-1111-4111-8111-111111111111'
const POULET = '22222222-2222-4222-8222-222222222222'
const SIROP = '33333333-3333-4333-8333-333333333333'

interface Appareil {
  code: string
  owned: boolean
  capacity: number | null
  default_capacity: number
}
interface Cuisine {
  version: number
  configured: boolean
  supplement: { food_id: string; name: string; protein_100g: number } | null
  appliances: Appareil[]
}

const appareil = (code: string, owned: boolean, capacity: number | null, defaultCapacity = 1): Appareil => ({
  code,
  owned,
  capacity,
  default_capacity: defaultCapacity,
})
// L'ordre de l'API est celui des codes ; l'écran suit celui de la spec (§ 7).
const CUISINE: Cuisine = {
  version: 3,
  configured: true,
  supplement: { food_id: SKYR, name: 'Skyr', protein_100g: 10 },
  appliances: [
    appareil('air_fryer', false, null),
    appareil('autocuiseur', false, null),
    appareil('batteur', true, 1),
    appareil('blender', false, null),
    appareil('four', true, 2, 2),
    appareil('micro_ondes', true, 1),
    appareil('plaques', true, 4, 4),
    appareil('robot_cuiseur', false, null),
  ],
}
const aliment = (id: string, name: string, protein: number) => ({
  id,
  name,
  per_100g: { kcal: 100, protein_g: protein },
  unit: 'g',
  unit_g: 1,
  source: 'manual',
})
const PRODUITS = { items: [aliment(POULET, '<b>Poulet</b>', 25), aliment(SIROP, 'Sirop', 0), aliment(SKYR, 'Skyr', 10)], next_cursor: null }
const ecrite = (cuisine: Cuisine) => ({ ...cuisine, patch: { cards: {}, server_now: '2026-11-20T18:00:00Z' } })
const avec = (cuisine: Cuisine, code: string, owned: boolean, capacity: number | null): Cuisine => ({
  ...cuisine,
  version: cuisine.version + 1,
  appliances: cuisine.appliances.map((one) => (one.code === code ? { ...one, owned, capacity } : one)),
})
const probleme = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { type: `https://notre-popote.fr/problemes/${code}`, title: 'Refus', status, detail: '', instance: 'r1', code, ...extra },
    { status, headers: PROBLEME },
  )

interface Envoi {
  url: string
  body: unknown
  ifMatch: string | null
  key: string | null
}

/** L'API de la cuisine ; `envois` garde chaque écriture notée par `note`, `lectures` compte les lectures de la cuisine. */
function api({ cuisine = CUISINE, placement = { fill_meals: null } as object, produits = PRODUITS as object } = {}) {
  const envois: Envoi[] = []
  const lectures = { cuisine: 0 }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    // La carte « Aide et bugs » lit « Mes signalements » : son point vert.
    http.get(`${API}/me/bug-reports`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/household/kitchen`, () => {
      lectures.cuisine += 1
      return HttpResponse.json(cuisine)
    }),
    http.get(`${API}/me/placement-settings`, () => HttpResponse.json(placement)),
    http.get(`${API}/foods`, () => HttpResponse.json(produits)),
    http.get(`${API}/me/remembered`, () => HttpResponse.json({ total: 0, genres: [] })),
  )
  const note = async (request: Request) => {
    envois.push({
      url: new URL(request.url).pathname,
      body: await request.json(),
      ifMatch: request.headers.get('If-Match'),
      key: request.headers.get('Idempotency-Key'),
    })
  }
  return { envois, lectures, note }
}

function monte() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/reglages/cuisine'] }) })
  return render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

const titre = () => screen.findByRole('heading', { name: settings.cards.kitchen, level: 1 })
const carte = (nom: string) => screen.getByRole('region', { name: nom })
const pressables = (dans: HTMLElement) =>
  within(dans)
    .getAllByRole('button')
    .filter((bouton) => bouton.hasAttribute('aria-pressed'))
const appareils = () => pressables(carte(textes.appliances.title))
const pastille = (nom: string) => within(carte(textes.appliances.title)).getByRole('button', { name: nom })
const plusDe = (nom: string) => within(carte(textes.appliances.title)).queryByRole('button', { name: textes.appliances.capacityOf(nom) })
const changer = () => within(carte(textes.supplement.title)).getByRole('button', { name: textes.supplement.change })
const annonce = (phrase: string) => waitFor(() => expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(phrase))

describe('/reglages/cuisine : les appareils, le complément et les repas à remplir', () => {
  it('montre une pastille par appareil, dans l’ordre de la spec, le complément et les repas à remplir', async () => {
    api()
    const { container } = monte()
    await titre()
    await waitFor(() => expect(document.title).toBe(navigation.titreCuisine))

    expect(appareils().map((bouton) => [bouton.textContent, bouton.getAttribute('aria-pressed')])).toEqual([
      ['Four · 2 plats', 'true'],
      ['Plaques · 4 feux', 'true'],
      ['Micro-ondes', 'true'],
      ['Autocuiseur', 'false'],
      ['Robot cuiseur', 'false'],
      ['Blender', 'false'],
      ['Batteur', 'true'],
      ['Friteuse à air', 'false'],
    ])
    // « … » n'est offert qu'à un appareil allumé.
    expect(plusDe('Four')).toBeInTheDocument()
    expect(plusDe('Autocuiseur')).not.toBeInTheDocument()

    const complement = carte(textes.supplement.title)
    expect(complement).toHaveTextContent('Skyr')
    expect(complement).toHaveTextContent(textes.supplement.protein(10))

    // Sans réponse de la personne, le placement remplit ses soirs (contrat de `/me/placement-settings`).
    const repas = carte(textes.meals.title)
    expect(within(repas).getByRole('button', { name: textes.meals.dinner })).toHaveAttribute('aria-pressed', 'true')
    expect(within(repas).getByRole('button', { name: textes.meals.lunch })).toHaveAttribute('aria-pressed', 'false')
    await verifieAxe(container)
  })

  it('nomme un appareil inconnu du front par son code, et ne compte au-delà d’un que ce qui se compte', async () => {
    api({ cuisine: { ...CUISINE, appliances: [appareil('autocuiseur', true, 2), appareil('wok', true, 1)] } })
    monte()
    await titre()
    expect(appareils().map((bouton) => bouton.textContent)).toEqual(['Autocuiseur · 2 à la fois', 'wok'])
  })

  it('éteindre le four n’écrit que lui, sur la version lue, et attend la réponse ; un second appui n’écrit rien', async () => {
    const { envois, note } = api()
    let repond: () => void = () => undefined
    serveur.use(
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        await new Promise<void>((resolve) => (repond = resolve))
        return HttpResponse.json(ecrite(avec(CUISINE, 'four', false, null)))
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    const four = pastille('Four · 2 plats')
    await user.click(four)
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: '/api/v1/household/kitchen/appliances/four', body: { owned: false }, ifMatch: '"v3"' })
    expect(envois[0]?.key).toMatch(/^".+"$/)

    // En attente : la pastille garde son état, les autres attendent, et « Annuler » est offert.
    expect(four).toHaveAttribute('aria-pressed', 'true')
    expect(four).toHaveAttribute('aria-busy', 'true')
    expect(pastille('Plaques · 4 feux')).toHaveAttribute('aria-disabled', 'true')
    expect(within(carte(textes.appliances.title)).getByText(composants.enAttente)).toBeInTheDocument()
    await user.click(pastille('Plaques · 4 feux'))
    await user.click(four)
    expect(envois).toHaveLength(1)

    repond()
    await waitFor(() => expect(pastille('Four')).toHaveAttribute('aria-pressed', 'false'))
    expect(pastille('Four')).toHaveFocus()
    expect(plusDe('Four')).not.toBeInTheDocument()
    await annonce(textes.appliances.off('Four'))
    expect(within(carte(textes.appliances.title)).queryByText(composants.enAttente)).not.toBeInTheDocument()
  })

  it('allumer un appareil ne donne pas de nombre : il garde le sien, ou prend celui par défaut', async () => {
    const { envois, note } = api()
    serveur.use(
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ecrite(avec(CUISINE, 'autocuiseur', true, 1)))
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(pastille('Autocuiseur'))
    await waitFor(() => expect(pastille('Autocuiseur')).toHaveAttribute('aria-pressed', 'true'))
    expect(envois.map(({ url, body }) => [url, body])).toEqual([['/api/v1/household/kitchen/appliances/autocuiseur', { owned: true }]])
    await annonce(textes.appliances.on('Autocuiseur'))
  })

  it('« … » règle ce que prend le four, de 1 à 8 : 0 et 9 sont refusés sans rien écrire', async () => {
    const { envois, note } = api()
    serveur.use(
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ecrite(avec(CUISINE, 'four', true, 3)))
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    const plus = plusDe('Four')!
    await user.click(plus)
    const feuille = await screen.findByRole('dialog', { name: textes.appliances.capacityOf('Four') })
    const champ = within(feuille).getByRole('textbox')
    for (const refuse of ['9', '0']) {
      await user.clear(champ)
      await user.type(champ, `${refuse}{Enter}`)
      expect(within(feuille).getByRole('alert')).toHaveTextContent(textes.appliances.capacityRange)
    }
    await user.clear(champ)
    await user.type(champ, '3{Enter}')
    expect(envois).toHaveLength(0)
    await user.click(within(feuille).getByRole('button', { name: textes.confirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois.map(({ url, body }) => [url, body])).toEqual([['/api/v1/household/kitchen/appliances/four', { owned: true, capacity: 3 }]])
    expect(pastille('Four · 3 plats')).toHaveAttribute('aria-pressed', 'true')
    await annonce(textes.appliances.on('Four · 3 plats'))
  })

  it('une cuisine changée entre-temps par l’autre : l’écran montre la cuisine à jour et le dit', async () => {
    const { envois, note } = api()
    const aJour = avec(CUISINE, 'plaques', false, null)
    serveur.use(
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        return probleme(412, 'precondition_echouee', { current: aJour })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(pastille('Four · 2 plats'))

    const alerte = await within(carte(textes.appliances.title)).findByRole('alert')
    expect(alerte).toHaveTextContent(`${textes.stale.strong} ${textes.stale.after}`)
    expect(pastille('Plaques')).toHaveAttribute('aria-pressed', 'false')
    expect(pastille('Four · 2 plats')).toHaveAttribute('aria-pressed', 'true')
    expect(envois).toHaveLength(1)
  })

  it('« Annuler » laisse la pastille comme elle était et relit la cuisine (l’écriture a pu passer)', async () => {
    const { envois, lectures, note } = api()
    serveur.use(
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        await delay('infinite')
        return HttpResponse.json({})
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    const avant = lectures.cuisine
    await user.click(pastille('Four · 2 plats'))
    await waitFor(() => expect(envois).toHaveLength(1))

    await user.click(within(carte(textes.appliances.title)).getByRole('button', { name: composants.annuler }))
    expect(within(carte(textes.appliances.title)).queryByText(composants.enAttente)).not.toBeInTheDocument()
    expect(pastille('Four · 2 plats')).toHaveAttribute('aria-pressed', 'true')
    expect(pastille('Four · 2 plats')).not.toHaveAttribute('aria-busy')
    expect(pastille('Four · 2 plats')).toHaveFocus()
    await waitFor(() => expect(lectures.cuisine).toBe(avant + 1))
    expect(within(carte(textes.appliances.title)).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('« Changer » le complément : seuls les produits aux protéines connues, et « Aucun »', async () => {
    const { envois, note } = api()
    serveur.use(
      http.put(`${API}/household/kitchen/supplement`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ecrite({ ...CUISINE, version: 4, supplement: null }))
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(changer())
    const feuille = await screen.findByRole('dialog', { name: textes.supplement.title })
    // Le nom est une donnée : écrit tel quel, jamais lu comme du HTML.
    expect(pressables(feuille).map((choix) => [choix.textContent, choix.getAttribute('aria-pressed')])).toEqual([
      [`<b>Poulet</b>${textes.supplement.protein(25)}`, 'false'],
      [`Skyr${textes.supplement.protein(10)}`, 'true'],
      [textes.supplement.none, 'false'],
    ])
    expect(feuille.querySelector('b')).toBeNull()

    await user.click(within(feuille).getByRole('button', { name: textes.supplement.none }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois).toMatchObject([{ url: '/api/v1/household/kitchen/supplement', body: { food_id: null }, ifMatch: '"v3"' }])
    expect(envois[0]?.key).toMatch(/^".+"$/)
    expect(carte(textes.supplement.title)).toHaveTextContent(textes.supplement.none)
    await annonce(textes.supplement.chosenNone)
  })

  it('choisir un autre complément l’écrit ; un refus du serveur reste dans la feuille', async () => {
    const { envois, note } = api({ cuisine: { ...CUISINE, supplement: null } })
    serveur.use(
      http.put(`${API}/household/kitchen/supplement`, async ({ request }) => {
        await note(request)
        return probleme(422, 'complement_sans_proteines')
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    expect(carte(textes.supplement.title)).toHaveTextContent(textes.supplement.none)

    await user.click(changer())
    const feuille = await screen.findByRole('dialog', { name: textes.supplement.title })
    await user.click(within(feuille).getByRole('button', { name: `<b>Poulet</b> ${textes.supplement.protein(25)}` }))

    expect(await within(feuille).findByRole('alert')).toHaveTextContent(textes.supplement.noProtein)
    expect(envois).toMatchObject([{ body: { food_id: POULET } }])
  })

  it('toucher le complément déjà choisi ferme la feuille sans rien écrire', async () => {
    const { envois, note } = api()
    serveur.use(
      http.put(`${API}/household/kitchen/supplement`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ecrite(CUISINE))
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(changer())
    const feuille = await screen.findByRole('dialog', { name: textes.supplement.title })
    await user.click(within(feuille).getByRole('button', { pressed: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois).toEqual([])
  })

  it('sans produit aux protéines connues, la feuille le dit et garde « Aucun »', async () => {
    api({ produits: { items: [aliment(SIROP, 'Sirop', 0)], next_cursor: null } })
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(changer())
    const feuille = await screen.findByRole('dialog', { name: textes.supplement.title })
    expect(within(feuille).getByText(textes.supplement.noFood)).toBeInTheDocument()
    expect(pressables(feuille).map((choix) => choix.textContent)).toEqual([textes.supplement.none])
  })

  it('lit tous les produits, page après page', async () => {
    api()
    serveur.use(
      http.get(`${API}/foods`, ({ request }) =>
        new URL(request.url).searchParams.get('cursor') === 'p2'
          ? HttpResponse.json({ items: [aliment(SKYR, 'Skyr', 10)], next_cursor: null })
          : HttpResponse.json({ items: [aliment(POULET, 'Poulet', 25)], next_cursor: 'p2' }),
      ),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(changer())
    const feuille = await screen.findByRole('dialog', { name: textes.supplement.title })
    expect(pressables(feuille).map((choix) => choix.textContent)).toEqual([
      `Poulet${textes.supplement.protein(25)}`,
      `Skyr${textes.supplement.protein(10)}`,
      textes.supplement.none,
    ])
  })

  it('les repas à remplir : un appui écrit les deux, sous sa propre clé, et ne change qu’à la réponse', async () => {
    const envois: unknown[] = []
    const cles: (string | null)[] = []
    api()
    serveur.use(
      http.put(`${API}/me/placement-settings`, async ({ request }) => {
        const body = (await request.json()) as { fill_meals: { lunch: boolean; dinner: boolean } }
        envois.push(body)
        cles.push(request.headers.get('Idempotency-Key'))
        await delay(50)
        return HttpResponse.json(body)
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    const repas = carte(textes.meals.title)
    const midis = within(repas).getByRole('button', { name: textes.meals.lunch })
    await user.click(midis)
    expect(midis).toHaveAttribute('aria-pressed', 'false')
    expect(within(repas).getByText(composants.enAttente)).toBeInTheDocument()
    await user.click(midis)

    await waitFor(() => expect(midis).toHaveAttribute('aria-pressed', 'true'))
    expect(envois).toEqual([{ fill_meals: { lunch: true, dinner: true } }])
    await annonce(textes.meals.chosen({ lunch: true, dinner: true }))

    await user.click(within(repas).getByRole('button', { name: textes.meals.dinner }))
    await waitFor(() => expect(within(repas).getByRole('button', { name: textes.meals.dinner })).toHaveAttribute('aria-pressed', 'false'))
    expect(envois.at(-1)).toEqual({ fill_meals: { lunch: true, dinner: false } })
    expect(cles).toEqual([expect.stringMatching(/^"[0-9a-f-]{36}"$/), expect.stringMatching(/^"[0-9a-f-]{36}"$/)])
    expect(cles[0]).not.toBe(cles[1])
  })

  it('« Annuler » sur les repas les laisse comme ils étaient et les relit', async () => {
    let lectures = 0
    api()
    serveur.use(
      http.get(`${API}/me/placement-settings`, () => {
        lectures += 1
        return HttpResponse.json({ fill_meals: null })
      }),
      http.put(`${API}/me/placement-settings`, async () => {
        await delay('infinite')
        return HttpResponse.json({})
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    const repas = carte(textes.meals.title)
    const midis = within(repas).getByRole('button', { name: textes.meals.lunch })
    const avant = lectures
    await user.click(midis)
    await user.click(within(repas).getByRole('button', { name: composants.annuler }))

    expect(within(repas).queryByText(composants.enAttente)).not.toBeInTheDocument()
    expect(midis).toHaveAttribute('aria-pressed', 'false')
    expect(midis).toHaveFocus()
    await waitFor(() => expect(lectures).toBe(avant + 1))
    expect(within(repas).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('ni midi ni soir est un choix ; un refus du serveur est dit sous les repas', async () => {
    api({ placement: { fill_meals: { lunch: false, dinner: false } } })
    serveur.use(http.put(`${API}/me/placement-settings`, () => probleme(500, 'erreur_interne')))
    const user = userEvent.setup()
    monte()
    await titre()
    const repas = carte(textes.meals.title)
    expect(within(repas).getByRole('button', { name: textes.meals.dinner })).toHaveAttribute('aria-pressed', 'false')
    expect(within(repas).getByRole('button', { name: textes.meals.lunch })).toHaveAttribute('aria-pressed', 'false')

    await user.click(within(repas).getByRole('button', { name: textes.meals.dinner }))
    expect(await within(repas).findByRole('alert')).not.toBeEmptyDOMElement()
    expect(within(repas).getByRole('button', { name: textes.meals.dinner })).toHaveAttribute('aria-pressed', 'false')
  })
})
