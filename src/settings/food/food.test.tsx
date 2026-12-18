import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { creeRouteur } from '../../router'
import { navigation } from '../../textes/navigation'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { plain } from '../../test/plain'
import { MotionProvider } from '../../ui/MotionProvider'

const textes = settings.food

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const FOYER = {
  id: 'f1',
  name: 'Sam et Léa',
  seats: 2,
  members: [
    { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true },
    { id: 'p2', first_name: 'Léa', role: 'member', is_me: false },
  ],
}
const OBJECTIFS = {
  bounds: { energy_kcal: { min: 1000, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } },
  current: null,
  pending: null,
  latest: null,
  per_meal: null,
  first_time: true,
  effective_from_next: '2026-11-20',
  version: 'v1',
}

const INCONNUES = { consented: false, allergens: [] }
const MOI = { member_id: 'p1', first_name: 'Sam', is_me: true, vegetarian: false, more_protein: true, allergies: INCONNUES }
const LEA = { member_id: 'p2', first_name: 'Léa', is_me: false, vegetarian: true, more_protein: false, allergies: { consented: true, allergens: ['peanut', 'milk'] } }

interface Envoi {
  method: string
  url: string
  body: unknown
  key: string | null
}

/** L'API de « Ce que je mange » ; `envois` garde chaque écriture, que chaque route rend comme l'API rendrait la ligne de la personne. */
function api({ moi = MOI as object, autres = [LEA] as object[] } = {}) {
  const envois: Envoi[] = []
  let lue = moi
  const note = async (request: Request) => {
    const text = await request.text()
    envois.push({ method: request.method, url: new URL(request.url).pathname, body: text === '' ? null : JSON.parse(text), key: request.headers.get('Idempotency-Key') })
  }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    http.get(`${API}/household`, () => HttpResponse.json(FOYER)),
    http.get(`${API}/me/goals`, () => HttpResponse.json(OBJECTIFS)),
    http.get(`${API}/household/food-preferences`, () => HttpResponse.json({ members: [lue, ...autres] })),
    http.put(`${API}/me/food-preferences/:key`, async ({ request, params }) => {
      await note(request)
      const { enabled } = envois.at(-1)!.body as { enabled: boolean }
      lue = { ...lue, [params.key as string]: enabled }
      return HttpResponse.json(lue)
    }),
    http.put(`${API}/me/allergies`, async ({ request }) => {
      await note(request)
      // Le temps d'un second appui : il ne doit rien envoyer.
      await delay(50)
      const { allergens } = envois.at(-1)!.body as { allergens: string[] }
      lue = { ...lue, allergies: { consented: true, allergens } }
      return HttpResponse.json(lue)
    }),
    http.delete(`${API}/me/allergies`, async ({ request }) => {
      await note(request)
      lue = { ...lue, allergies: INCONNUES }
      return HttpResponse.json(lue)
    }),
  )
  return { envois }
}

function monte(adresse = '/reglages/objectifs/ce-que-je-mange') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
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

const titre = () => screen.findByRole('heading', { name: textes.title, level: 1 })
const gouts = () => screen.getByRole('region', { name: textes.tastes.title })
const allergies = () => screen.getByRole('region', { name: textes.allergies.title })
const interrupteur = (nom: string) => within(gouts()).getByRole('switch', { name: nom })
const allergene = (nom: string) => within(allergies()).getByRole('button', { name: nom })
const CLE = /^"[0-9a-f-]{36}"$/
// Un refus que les reprises ne rejouent pas.
const REFUS = () => HttpResponse.json({ title: 'Refus', status: 422, code: 'refus' }, { status: 422, headers: PROBLEME })

describe('/reglages/objectifs/ce-que-je-mange', () => {
  it('s’ouvre depuis « Mes objectifs », et son retour y mène', async () => {
    api()
    const user = userEvent.setup()
    monte('/reglages/objectifs')
    await screen.findByRole('heading', { name: settings.cards.goals, level: 1 })
    await user.click(screen.getByRole('link', { name: textes.open }))

    expect(await titre()).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe(navigation.titreCeQueJeMange))
    await user.click(screen.getByRole('link', { name: textes.back }))
    expect(await screen.findByRole('heading', { name: settings.cards.goals, level: 1 })).toBeInTheDocument()
  })

  it('mes goûts tels que l’API les rend ; ceux de l’autre en lecture seule, ses allergies nommées', async () => {
    api()
    const { container } = monte()
    await titre()

    expect(interrupteur(textes.tastes.vegetarian)).toHaveAttribute('aria-checked', 'false')
    expect(interrupteur(textes.tastes.moreProtein)).toHaveAttribute('aria-checked', 'true')
    const lea = screen.getByRole('region', { name: textes.other.title('Léa') })
    expect(within(lea).queryByRole('switch')).toBeNull()
    expect(within(lea).queryByRole('button')).toBeNull()
    expect(lea).toHaveTextContent(textes.other.vegetarian)
    expect(lea).not.toHaveTextContent(textes.other.moreProtein)
    // Au milieu d'une phrase, un nom d'allergène s'écrit en minuscules.
    expect(lea).toHaveTextContent('Allergies : arachides, lait.')
    await verifieAxe(container)
  })

  it('l’autre, sans allergie dite ou avec aucune : la page le dit, sans inventer', async () => {
    api({ autres: [{ ...LEA, allergies: INCONNUES }, { ...LEA, member_id: 'p3', first_name: 'Noé', allergies: { consented: true, allergens: [] } }] })
    monte()
    await titre()
    expect(screen.getByRole('region', { name: textes.other.title('Léa') })).toHaveTextContent(textes.other.unknownAllergies)
    expect(screen.getByRole('region', { name: textes.other.title('Noé') })).toHaveTextContent(textes.other.noAllergy)
  })

  it('« Végétarien » s’écrit seul, avec sa clé, et ne bascule qu’à la réponse de l’API', async () => {
    const { envois } = api()
    serveur.use(http.put(`${API}/me/food-preferences/:key`, () => delay('infinite'), { once: true }))
    const user = userEvent.setup()
    monte()
    await titre()

    await user.click(interrupteur(textes.tastes.vegetarian))
    expect(interrupteur(textes.tastes.vegetarian)).toHaveAttribute('aria-checked', 'false')
    await user.click(within(gouts()).getByRole('button', { name: /annuler/i }))
    await user.click(interrupteur(textes.tastes.vegetarian))
    await waitFor(() => expect(interrupteur(textes.tastes.vegetarian)).toHaveAttribute('aria-checked', 'true'))
    expect(envois).toEqual([{ method: 'PUT', url: '/api/v1/me/food-preferences/vegetarian', body: { enabled: true }, key: expect.stringMatching(CLE) }])
    expect(interrupteur(textes.tastes.moreProtein)).toHaveAttribute('aria-checked', 'true')
  })

  it('une écriture refusée : la phrase de l’erreur, et l’interrupteur reste où l’API le garde', async () => {
    api()
    serveur.use(http.put(`${API}/me/food-preferences/:key`, REFUS))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(interrupteur(textes.tastes.moreProtein))
    expect(await within(gouts()).findByRole('alert')).not.toBeEmptyDOMElement()
    expect(interrupteur(textes.tastes.moreProtein)).toHaveAttribute('aria-checked', 'true')
  })

  it('le refus d’un goût s’efface quand une autre écriture passe : il ne dit plus rien de l’écran', async () => {
    api()
    serveur.use(http.put(`${API}/me/food-preferences/:key`, REFUS, { once: true }))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(interrupteur(textes.tastes.vegetarian))
    expect(await within(gouts()).findByRole('alert')).not.toBeEmptyDOMElement()

    await user.click(interrupteur(textes.tastes.moreProtein))
    await waitFor(() => expect(interrupteur(textes.tastes.moreProtein)).toHaveAttribute('aria-checked', 'false'))
    expect(within(gouts()).queryByRole('alert')).toBeNull()
    expect(interrupteur(textes.tastes.vegetarian)).toHaveAttribute('aria-checked', 'false')
  })

  it('un goût encore en route quand l’autre passe garde sa fin : il bascule, puis se touche de nouveau', async () => {
    const { envois } = api()
    let libere!: () => void
    const porte = new Promise<void>((resolve) => (libere = resolve))
    // Après la porte, la réponse est celle de l'API simulée.
    serveur.use(http.put(`${API}/me/food-preferences/vegetarian`, () => porte.then(() => undefined), { once: true }))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(interrupteur(textes.tastes.vegetarian))
    await user.click(interrupteur(textes.tastes.moreProtein))
    await waitFor(() => expect(interrupteur(textes.tastes.moreProtein)).toHaveAttribute('aria-checked', 'false'))

    libere()
    await waitFor(() => expect(interrupteur(textes.tastes.vegetarian)).toHaveAttribute('aria-checked', 'true'))
    await user.click(interrupteur(textes.tastes.vegetarian))
    await waitFor(() => expect(interrupteur(textes.tastes.vegetarian)).toHaveAttribute('aria-checked', 'false'))
    // La première, retenue à la porte, n'est notée qu'à son passage.
    expect(envois.map(({ url }) => url)).toEqual([
      '/api/v1/me/food-preferences/more_protein',
      '/api/v1/me/food-preferences/vegetarian',
      '/api/v1/me/food-preferences/vegetarian',
    ])
  })

  it('des allergies jamais dites : rien ne se choisit avant l’accord ; « Pas maintenant » n’envoie rien', async () => {
    const { envois } = api()
    const user = userEvent.setup()
    monte()
    await titre()

    expect(allergies()).toHaveTextContent(textes.allergies.unknown)
    expect(within(allergies()).queryByRole('group', { name: textes.allergies.pick })).toBeNull()
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.tell }))
    expect(allergies()).toHaveTextContent(textes.allergies.consent.strong)
    expect(allergies()).toHaveTextContent(/partent au service qui me fait réfléchir/)
    expect(within(allergies()).queryByRole('group', { name: textes.allergies.pick })).toBeNull()

    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.consent.decline }))
    expect(within(allergies()).getByRole('button', { name: textes.allergies.tell })).toHaveFocus()
    expect(envois).toEqual([])
  })

  it('après « J’accepte », les quatorze allergènes ; « Enregistrer » envoie le choix et l’accord, une seule fois', async () => {
    const { envois } = api()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.tell }))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.consent.accept }))

    const choix = within(allergies()).getByRole('group', { name: textes.allergies.pick })
    expect(within(choix).getAllByRole('button')).toHaveLength(14)
    expect(choix.contains(document.activeElement)).toBe(true)
    await user.click(allergene('Lait'))
    await user.click(allergene('Arachides'))
    expect(allergene('Lait')).toHaveAttribute('aria-pressed', 'true')
    const enregistrer = within(allergies()).getByRole('button', { name: textes.allergies.save })
    await user.dblClick(enregistrer)

    expect(await within(allergies()).findByText(textes.allergies.saved)).toHaveRole('status')
    expect(envois).toEqual([{ method: 'PUT', url: '/api/v1/me/allergies', body: { allergens: ['peanut', 'milk'], consent: true }, key: expect.stringMatching(CLE) }])
    expect(allergene('Arachides')).toHaveAttribute('aria-pressed', 'true')
  })

  // Chaque étape se pose à la place de la précédente : le second clic d'une double tape (`detail` 2) tombe sur ce qui vient d'apparaître.
  it('une double tape sur « J’accepte » ouvre la liste sans cocher l’allergène posé à sa place ; la tape suivante, si', async () => {
    api()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.tell }))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.consent.accept }))
    fireEvent.click(allergene('Poisson'), { detail: 2 })
    expect(allergene('Poisson')).toHaveAttribute('aria-pressed', 'false')

    await user.click(allergene('Poisson'))
    expect(allergene('Poisson')).toHaveAttribute('aria-pressed', 'true')
  })

  it('une double tape sur « Retirer » pose la question sans y répondre', async () => {
    const { envois } = api({ moi: { ...MOI, allergies: { consented: true, allergens: ['gluten'] } } })
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.withdraw }))
    fireEvent.click(within(allergies()).getByRole('button', { name: textes.allergies.withdrawYes }), { detail: 2 })
    fireEvent.click(within(allergies()).getByRole('button', { name: textes.allergies.withdrawNo }), { detail: 2 })

    expect(allergies()).toHaveTextContent(plain(textes.allergies.withdrawQuestion))
    expect(envois).toEqual([])
  })

  it('un allergène touché pendant l’enregistrement : l’enregistrement suivant part quand même', async () => {
    const { envois } = api()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.tell }))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.consent.accept }))
    await user.click(allergene('Lait'))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.save }))
    await user.click(allergene('Œufs'))
    await waitFor(() => expect(within(allergies()).getByRole('button', { name: textes.allergies.save })).not.toHaveAttribute('aria-disabled', 'true'))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.save }))

    await waitFor(() => expect(envois.map(({ body }) => body)).toEqual([{ allergens: ['milk'], consent: true }, { allergens: ['milk', 'egg'], consent: true }]))
  })

  it('l’accord donné sans allergie : « Aucune allergie », que le filtre distingue de « je ne sais pas »', async () => {
    const { envois } = api()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.tell }))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.consent.accept }))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.save }))

    expect(await within(allergies()).findByText(textes.allergies.none)).toBeInTheDocument()
    expect(envois.map(({ body }) => body)).toEqual([{ allergens: [], consent: true }])
  })

  it('l’enregistrement refusé : la phrase de l’erreur, le choix reste à l’écran', async () => {
    api()
    serveur.use(http.put(`${API}/me/allergies`, REFUS))
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.tell }))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.consent.accept }))
    await user.click(allergene('Soja'))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.save }))

    expect(await within(allergies()).findByRole('alert')).not.toBeEmptyDOMElement()
    expect(allergene('Soja')).toHaveAttribute('aria-pressed', 'true')
  })

  it('des allergies dites : leur choix tel que l’API le rend ; « Retirer » demande, « Garder » ne fait rien, « Retirer » efface ; le focus suit', async () => {
    const { envois } = api({ moi: { ...MOI, allergies: { consented: true, allergens: ['gluten'] } } })
    const user = userEvent.setup()
    monte()
    await titre()

    expect(allergene('Gluten')).toHaveAttribute('aria-pressed', 'true')
    expect(allergene('Lait')).toHaveAttribute('aria-pressed', 'false')
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.withdraw }))
    expect(allergies()).toHaveTextContent(plain(textes.allergies.withdrawQuestion))
    // La question remplace le lien qui avait le focus : il va à la réponse qui ne défait rien.
    expect(within(allergies()).getByRole('button', { name: textes.allergies.withdrawNo })).toHaveFocus()
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.withdrawNo }))
    expect(within(allergies()).getByRole('button', { name: textes.allergies.withdraw })).toHaveFocus()
    expect(envois).toEqual([])

    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.withdraw }))
    await user.click(within(allergies()).getByRole('button', { name: textes.allergies.withdrawYes }))
    expect(await within(allergies()).findByText(textes.allergies.withdrawn)).toHaveRole('status')
    expect(allergies()).toHaveTextContent(textes.allergies.unknown)
    await waitFor(() => expect(within(allergies()).getByRole('button', { name: textes.allergies.tell })).toHaveFocus())
    expect(envois).toEqual([{ method: 'DELETE', url: '/api/v1/me/allergies', body: null, key: null }])
  })

  it('les prénoms et ce que rend l’API restent du texte, jamais du HTML', async () => {
    api({ autres: [{ ...LEA, first_name: '<b>Léa</b>' }] })
    monte()
    await titre()
    expect(screen.getByRole('region', { name: textes.other.title('<b>Léa</b>') })).toBeInTheDocument()
    expect(document.querySelector('main b')).toBeNull()
  })
})
