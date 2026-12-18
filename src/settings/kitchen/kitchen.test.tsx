import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
import { plain } from '../../test/plain'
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
const aliment = (id: string, name: string, protein: number, { unit = 'g', unit_g = 1, version = 1 } = {}) => ({
  id,
  name,
  per_100g: { kcal: 100, protein_g: protein },
  unit,
  unit_g,
  source: 'manual',
  version,
  eligible_as_supplement: protein > 0,
})
const PRODUITS = {
  items: [aliment(POULET, '<b>Poulet</b>', 25), aliment(SIROP, 'Sirop', 0), aliment(SKYR, 'Skyr', 10, { unit: 'pot', unit_g: 125 })],
  next_cursor: null,
}
const REGLAGES = {
  person: { first_name: 'Sam', color_slot: 1 },
  household: { members: [{ first_name: 'Sam', color_slot: 1, is_me: true }], custom_name: null, seats_free: 1 },
  cards: {
    goals: null,
    notifications: { state: 'off', devices_activated: 0 },
    kitchen: { state: 'set', appliances: ['four', 'plaques'], supplement: { name: 'Skyr' } },
    household: { state: 'alone' },
    popote: null,
    help: { open_reports: 0, fixed_unseen: 0 },
  },
  dots: { to_set: [], green: [] },
}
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

  it('la marmite dit à quoi sert la cuisine, comme sur les autres écrans des réglages', async () => {
    api()
    monte()
    await titre()

    const bulle = screen.getByText(textes.bubble.strong).closest('p')
    expect(plain(bulle?.textContent ?? null)).toBe(`${textes.bubble.strong} ${textes.bubble.after}`)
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

  it('« C’est bon » lit le champ tapé sans l’avoir quitté : 99 est refusé, rien n’est écrit, le focus reste au champ ; 5 est écrit', async () => {
    const { envois, note } = api()
    serveur.use(
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ecrite(avec(CUISINE, 'four', true, 5)))
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(plusDe('Four')!)
    const feuille = await screen.findByRole('dialog', { name: textes.appliances.capacityOf('Four') })
    const champ = within(feuille).getByRole('textbox')
    await user.clear(champ)
    await user.type(champ, '99')
    await user.click(within(feuille).getByRole('button', { name: textes.confirm }))
    expect(within(feuille).getByRole('alert')).toHaveTextContent(textes.appliances.capacityRange)
    expect(document.activeElement).toBe(champ)
    expect(envois).toHaveLength(0)

    await user.clear(champ)
    await user.type(champ, '5')
    await user.click(within(feuille).getByRole('button', { name: textes.confirm }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois.map(({ body }) => body)).toEqual([{ owned: true, capacity: 5 }])
  })

  it('« C’est bon » touché sans que le champ ait perdu le focus (souris d’un PC, doigt) lit ce qui est tapé : 99 est refusé, 5 est écrit', async () => {
    const { envois, note } = api()
    serveur.use(
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        return HttpResponse.json(ecrite(avec(CUISINE, 'plaques', true, 5)))
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(plusDe('Plaques')!)
    const feuille = await screen.findByRole('dialog', { name: textes.appliances.capacityOf('Plaques') })
    const champ = within(feuille).getByRole('textbox')
    const cEstBon = within(feuille).getByRole('button', { name: textes.confirm })
    await user.clear(champ)
    await user.type(champ, '99')
    fireEvent.click(cEstBon)
    expect(within(feuille).getByRole('alert')).toHaveTextContent(textes.appliances.capacityRange)
    expect(document.activeElement).toBe(champ)
    expect(envois).toHaveLength(0)

    await user.clear(champ)
    await user.type(champ, '5')
    fireEvent.click(cEstBon)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois.map(({ body }) => body)).toEqual([{ owned: true, capacity: 5 }])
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

  it('la capacité d’un appareil que l’autre vient de retirer (412) : la feuille se ferme sur le refus, la pastille reprend le focus, les cartes se relisent', async () => {
    const { envois, note } = api()
    const lectures = { reglages: 0 }
    serveur.use(
      // Sur un grand écran, les cartes des réglages restent à côté de la cuisine : la sienne doit suivre l'appareil retiré.
      http.get(`${API}/me/settings`, () => {
        lectures.reglages += 1
        return HttpResponse.json(REGLAGES)
      }),
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        return probleme(412, 'precondition_echouee', { current: avec(CUISINE, 'plaques', false, null) })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await waitFor(() => expect(lectures.reglages).toBeGreaterThan(0))
    const avant = lectures.reglages

    await user.click(plusDe('Plaques')!)
    const feuille = await screen.findByRole('dialog', { name: textes.appliances.capacityOf('Plaques') })
    await user.click(within(feuille).getByRole('button', { name: textes.confirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await within(carte(textes.appliances.title)).findByRole('alert')).toHaveTextContent(`${textes.stale.strong} ${textes.stale.after}`)
    expect(pastille('Plaques')).toHaveAttribute('aria-pressed', 'false')
    expect(plusDe('Plaques')).toBeNull()
    await waitFor(() => expect(pastille('Plaques')).toHaveFocus())
    await waitFor(() => expect(lectures.reglages).toBeGreaterThan(avant))
    expect(envois).toHaveLength(1)
  })

  it('la capacité que l’autre vient de changer (412) : la feuille se ferme, la carte montre la sienne et le dit, rien n’est rejoué', async () => {
    const { envois, note } = api()
    serveur.use(
      http.put(`${API}/household/kitchen/appliances/:code`, async ({ request }) => {
        await note(request)
        return probleme(412, 'precondition_echouee', { current: avec(CUISINE, 'four', true, 3) })
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(plusDe('Four')!)
    const feuille = await screen.findByRole('dialog', { name: textes.appliances.capacityOf('Four') })
    const champ = within(feuille).getByRole('textbox')
    await user.clear(champ)
    await user.type(champ, '5')
    await user.click(within(feuille).getByRole('button', { name: textes.confirm }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await within(carte(textes.appliances.title)).findByRole('alert')).toHaveTextContent(`${textes.stale.strong} ${textes.stale.after}`)
    expect(pastille('Four · 3 plats')).toHaveAttribute('aria-pressed', 'true')
    expect(envois.map(({ body }) => body)).toEqual([{ owned: true, capacity: 5 }])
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

describe('/reglages/cuisine : « Nos produits »', () => {
  const produits = () => carte(textes.products.title)
  const lignes = () => within(produits()).getAllByRole('button')
  const ligne = (nom: string) => within(produits()).getByRole('button', { name: (accessibleName) => accessibleName.startsWith(nom) })
  const feuille = (nom: string) => screen.findByRole('dialog', { name: nom })
  const champ = (dans: HTMLElement, nom: string) => within(dans).getByRole<HTMLInputElement>('textbox', { name: nom })
  const champs = textes.products.fields
  const corrige = (produit: ReturnType<typeof aliment>, valeurs: Partial<ReturnType<typeof aliment>>) => ({ ...produit, ...valeurs, version: produit.version + 1 })
  const [POULET_LU, , SKYR_LU] = PRODUITS.items as [ReturnType<typeof aliment>, ReturnType<typeof aliment>, ReturnType<typeof aliment>]

  /** `PATCH /foods/{id}` : `reponse` dit ce que l'API rend ; chaque envoi est noté. */
  function correction(reponse: (body: Record<string, unknown>) => Response | Promise<Response>) {
    const { envois, note, lectures } = api()
    serveur.use(
      http.patch(`${API}/foods/:id`, async ({ request }) => {
        await note(request)
        return reponse(envois.at(-1)?.body as Record<string, unknown>)
      }),
    )
    return { envois, lectures }
  }

  /** `DELETE /foods/{id}` : `reponse` dit ce que l'API rend ; chaque envoi est noté. */
  function retrait(reponse: () => Response | Promise<Response>, options?: Parameters<typeof api>[0]) {
    const { lectures } = api(options)
    const retraits: { url: string; ifMatch: string | null }[] = []
    serveur.use(
      http.delete(`${API}/foods/:id`, ({ request }) => {
        retraits.push({ url: new URL(request.url).pathname, ifMatch: request.headers.get('If-Match') })
        return reponse()
      }),
    )
    return { retraits, lectures }
  }

  async function ouvre(nom: string) {
    const user = userEvent.setup()
    const vue = monte()
    await titre()
    await user.click(ligne(nom))
    return { user, vue, dialogue: await feuille(nom) }
  }

  async function remplace(user: ReturnType<typeof userEvent.setup>, input: HTMLInputElement, valeur: string) {
    await user.clear(input)
    if (valeur !== '') await user.type(input, valeur)
  }

  it('chaque produit : son nom tel quel, ses valeurs pour 100 g et son unité', async () => {
    api()
    const { container } = monte()
    await titre()
    expect(lignes().map((bouton) => bouton.textContent)).toEqual([
      `<b>Poulet</b>${textes.products.values(100, 25)}${textes.products.perGram}`,
      `Sirop${textes.products.values(100, 0)}${textes.products.perGram}`,
      `Skyr${textes.products.values(100, 10)}${textes.products.perUnit('pot', 125)}`,
    ])
    expect(produits().querySelector('b')).toBeNull()
    await verifieAxe(container)
  })

  it('sans produit : « Rien d’appris pour l’instant. »', async () => {
    api({ produits: { items: [], next_cursor: null } })
    monte()
    await titre()
    expect(produits()).toHaveTextContent(`${textes.products.empty.strong} ${textes.products.empty.after}`)
    expect(within(produits()).queryByRole('button')).not.toBeInTheDocument()
  })

  it('corriger : seules les valeurs changées partent, sur la version lue ; la liste suit la réponse et le focus revient à la ligne', async () => {
    const { envois } = correction((body) =>
      HttpResponse.json(corrige(POULET_LU, { name: 'Poulet rôti', per_100g: { kcal: 100, protein_g: 27.5 }, ...body })),
    )
    const { user, vue, dialogue } = await ouvre('<b>Poulet</b>')
    expect(champ(dialogue, champs.name)).toHaveValue('<b>Poulet</b>')
    expect(champ(dialogue, champs.kcal)).toHaveValue('100')
    expect(champ(dialogue, champs.protein)).toHaveValue('25')
    expect(champ(dialogue, champs.unit)).toHaveValue('g')
    expect(within(dialogue).queryByRole('textbox', { name: champs.weight })).not.toBeInTheDocument()
    await verifieAxe(vue.container)

    await remplace(user, champ(dialogue, champs.name), '  Poulet rôti ')
    await remplace(user, champ(dialogue, champs.protein), '27,5')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois).toEqual([
      {
        url: `/api/v1/foods/${POULET}`,
        body: { name: 'Poulet rôti', protein_g: 27.5 },
        ifMatch: '"v1"',
        key: expect.stringMatching(/^"[0-9a-f-]{36}"$/),
      },
    ])
    expect(lignes()[0]).toHaveTextContent(`Poulet rôti${textes.products.values(100, 27.5)}`)
    await annonce(textes.products.corrected('Poulet rôti'))
    await waitFor(() => expect(lignes()[0]).toHaveFocus())
  })

  it('l’unité part avec son poids ; « g » se compte au gramme, sans poids à dire', async () => {
    const { envois } = correction((body) => HttpResponse.json(corrige(POULET_LU, body)))
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await remplace(user, champ(dialogue, champs.unit), 'tranche')
    await remplace(user, champ(dialogue, champs.weight), '30')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]?.body).toEqual({ unit: 'tranche', unit_g: 30 })

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(ligne('Skyr'))
    const skyr = await feuille('Skyr')
    expect(champ(skyr, champs.weight)).toHaveValue('125')
    await remplace(user, champ(skyr, champs.unit), 'G')
    expect(within(skyr).queryByRole('textbox', { name: champs.weight })).not.toBeInTheDocument()
    await user.click(within(skyr).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(envois).toHaveLength(2))
    expect(envois[1]).toMatchObject({ url: `/api/v1/foods/${SKYR}`, body: { unit: 'g', unit_g: 1 } })
  })

  it('une valeur hors des bornes de l’API est dite à son champ, et rien ne part', async () => {
    const { envois } = correction(() => HttpResponse.json(POULET_LU))
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await remplace(user, champ(dialogue, champs.name), '   ')
    await remplace(user, champ(dialogue, champs.kcal), '901')
    await remplace(user, champ(dialogue, champs.protein), 'beaucoup')
    await remplace(user, champ(dialogue, champs.unit), 'tranche')
    await remplace(user, champ(dialogue, champs.weight), '0,5')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))

    expect(champ(dialogue, champs.name)).toHaveAccessibleDescription(textes.products.invalid.name)
    expect(champ(dialogue, champs.kcal)).toHaveAccessibleDescription(textes.products.invalid.kcal)
    expect(champ(dialogue, champs.protein)).toHaveAccessibleDescription(textes.products.invalid.protein)
    expect(champ(dialogue, champs.weight)).toHaveAccessibleDescription(textes.products.invalid.weight)
    expect(champ(dialogue, champs.unit)).not.toHaveAttribute('aria-invalid')
    expect(envois).toEqual([])
  })

  it('« Enregistrer » sans rien changer ferme la feuille sans rien écrire', async () => {
    const { envois } = correction(() => HttpResponse.json(POULET_LU))
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois).toEqual([])
  })

  it('un nom déjà pris est dit au champ du nom, jusqu’à ce qu’on le corrige', async () => {
    correction(() => probleme(409, 'aliment_existe'))
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await remplace(user, champ(dialogue, champs.name), 'Skyr')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(champ(dialogue, champs.name)).toHaveAccessibleDescription(textes.products.nameTaken))

    await user.type(champ(dialogue, champs.name), ' grec')
    expect(champ(dialogue, champs.name)).not.toHaveAccessibleDescription(textes.products.nameTaken)
    expect(champ(dialogue, champs.name)).toBeValid()
  })

  it('le complément ramené à 0 g de protéines est refusé à son champ, jusqu’à ce qu’on le corrige', async () => {
    correction(() => probleme(422, 'complement_sans_proteines'))
    const { user, dialogue } = await ouvre('Skyr')
    await remplace(user, champ(dialogue, champs.protein), '0')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(champ(dialogue, champs.protein)).toHaveAccessibleDescription(textes.products.needsProtein))

    await user.type(champ(dialogue, champs.name), ' grec')
    expect(champ(dialogue, champs.protein)).toHaveAccessibleDescription(textes.products.needsProtein)
    await remplace(user, champ(dialogue, champs.protein), '9')
    expect(champ(dialogue, champs.protein)).not.toHaveAccessibleDescription(textes.products.needsProtein)
    expect(champ(dialogue, champs.protein)).toBeValid()
  })

  it('changé entre-temps (412) : la feuille montre le produit à jour, et l’envoi suivant part sur sa version', async () => {
    const aJour = corrige(POULET_LU, { per_100g: { kcal: 100, protein_g: 30 } })
    let premier = true
    const { envois } = correction((body) => {
      if (!premier)
        return HttpResponse.json({ ...aJour, ...body, version: aJour.version + 1 })
      premier = false
      return probleme(412, 'precondition_echouee', { current: aJour })
    })
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await remplace(user, champ(dialogue, champs.kcal), '120')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))

    expect(await within(dialogue).findByRole('alert')).toHaveTextContent(`${textes.products.stale.strong} ${textes.products.stale.after}`)
    expect(champ(dialogue, champs.protein)).toHaveValue('30')
    expect(champ(dialogue, champs.kcal)).toHaveValue('100')
    expect(lignes()[0]).toHaveTextContent(textes.products.values(100, 30))

    await remplace(user, champ(dialogue, champs.kcal), '120')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois.map(({ body, ifMatch }) => [body, ifMatch])).toEqual([[{ kcal: 120 }, '"v1"'], [{ kcal: 120 }, '"v2"']])
    expect(envois[0]?.key).not.toBe(envois[1]?.key)
  })

  it('deux appuis sur « Enregistrer » n’envoient qu’une correction', async () => {
    const { envois } = correction(async (body) => {
      await delay(50)
      return HttpResponse.json(corrige(POULET_LU, body))
    })
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await remplace(user, champ(dialogue, champs.kcal), '120')
    const enregistrer = within(dialogue).getByRole('button', { name: textes.products.save })
    // Deux appuis dans la même image : le bouton n'a pas encore été rendu occupé.
    act(() => {
      enregistrer.click()
      enregistrer.click()
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois).toHaveLength(1)
  })

  it('une réponse incertaine : « Enregistrer » rejoue la même correction, sous la même clé', async () => {
    let premier = true
    const { envois } = correction((body) => {
      if (!premier) return HttpResponse.json(corrige(POULET_LU, body))
      premier = false
      return probleme(409, 'requete_en_cours')
    })
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await remplace(user, champ(dialogue, champs.kcal), '120')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    expect(await within(dialogue).findByRole('alert')).not.toBeEmptyDOMElement()
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(envois).toHaveLength(2)
    expect(envois[1]?.key).toBe(envois[0]?.key)
  })

  it('corriger le complément relit la cuisine, qui en garde le nom', async () => {
    const { lectures } = correction((body) => HttpResponse.json(corrige(SKYR_LU, body)))
    const { user, dialogue } = await ouvre('Skyr')
    const avant = lectures.cuisine
    await remplace(user, champ(dialogue, champs.name), 'Skyr nature')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(lectures.cuisine).toBe(avant + 1))
  })

  it('retirer : la question d’abord, puis le retrait sur la version lue ; la ligne part et le focus va à la suivante', async () => {
    const { retraits } = retrait(() => new HttpResponse(null, { status: 204 }))
    const { user, dialogue } = await ouvre('Sirop')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.remove }))
    expect(within(dialogue).getByText(plain(textes.products.confirm.question('Sirop')))).toBeInTheDocument()
    expect(within(dialogue).getByRole('button', { name: textes.products.confirm.keep })).toHaveFocus()
    expect(retraits).toEqual([])
    await user.click(within(dialogue).getByRole('button', { name: textes.products.confirm.keep }))
    expect(within(dialogue).getByRole('button', { name: textes.products.remove })).toHaveFocus()

    await user.click(within(dialogue).getByRole('button', { name: textes.products.remove }))
    await user.click(within(dialogue).getByRole('button', { name: textes.products.confirm.yes }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(retraits).toEqual([{ url: `/api/v1/foods/${SIROP}`, ifMatch: '"v1"' }])
    expect(lignes().map((bouton) => bouton.textContent?.slice(0, 5))).toEqual(['<b>Po', 'Skyr1'])
    await annonce(textes.products.removed('Sirop'))
    await waitFor(() => expect(ligne('Skyr')).toHaveFocus())
  })

  it('retirer la dernière ligne : le focus va à la précédente, puis au titre de la carte quand il n’en reste aucune', async () => {
    retrait(() => new HttpResponse(null, { status: 204 }), { produits: { items: [POULET_LU, PRODUITS.items[1]], next_cursor: null } })
    const { user, dialogue } = await ouvre('Sirop')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.remove }))
    await user.click(within(dialogue).getByRole('button', { name: textes.products.confirm.yes }))
    await waitFor(() => expect(ligne('<b>Poulet</b>')).toHaveFocus())

    await user.click(ligne('<b>Poulet</b>'))
    const suivante = await feuille('<b>Poulet</b>')
    await user.click(within(suivante).getByRole('button', { name: textes.products.remove }))
    await user.click(within(suivante).getByRole('button', { name: textes.products.confirm.yes }))
    await waitFor(() => expect(within(produits()).getByRole('heading', { name: textes.products.title })).toHaveFocus())
    expect(produits()).toHaveTextContent(textes.products.empty.strong)
  })

  it('le complément ne se retire pas : dit sans rien envoyer', async () => {
    const { retraits } = retrait(() => new HttpResponse(null, { status: 204 }))
    const { user, dialogue } = await ouvre('Skyr')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.remove }))
    expect(within(dialogue).getByRole('alert')).toHaveTextContent(`${textes.products.isSupplement.strong} ${textes.products.isSupplement.after}`)
    expect(within(dialogue).queryByRole('button', { name: textes.products.confirm.yes })).not.toBeInTheDocument()
    expect(retraits).toEqual([])
  })

  it('devenu le complément entre-temps (409) : le même refus, et la cuisine relue', async () => {
    const { lectures } = retrait(() => probleme(409, 'produit_complement'))
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    const avant = lectures.cuisine
    await user.click(within(dialogue).getByRole('button', { name: textes.products.remove }))
    await user.click(within(dialogue).getByRole('button', { name: textes.products.confirm.yes }))
    expect(await within(dialogue).findByRole('alert')).toHaveTextContent(textes.products.isSupplement.strong)
    await waitFor(() => expect(lectures.cuisine).toBe(avant + 1))
    expect(lignes()).toHaveLength(3)
  })

  it('déjà retiré par l’autre (404) : le retrait est fait, la feuille se ferme', async () => {
    retrait(() => probleme(404, 'produit_introuvable'))
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.remove }))
    await user.click(within(dialogue).getByRole('button', { name: textes.products.confirm.yes }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(lignes()).toHaveLength(2)
  })

  it('corriger un produit retiré par l’autre (404) : la feuille se ferme, le dit, et la liste est relue', async () => {
    let lecturesProduits = 0
    correction(() => probleme(404, 'produit_introuvable'))
    serveur.use(
      http.get(`${API}/foods`, () => {
        lecturesProduits += 1
        return HttpResponse.json(lecturesProduits === 1 ? PRODUITS : { items: PRODUITS.items.slice(1), next_cursor: null })
      }),
    )
    const { user, dialogue } = await ouvre('<b>Poulet</b>')
    await remplace(user, champ(dialogue, champs.kcal), '120')
    await user.click(within(dialogue).getByRole('button', { name: textes.products.save }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await annonce(textes.products.gone)
    await waitFor(() => expect(lignes()).toHaveLength(2))
  })
})
