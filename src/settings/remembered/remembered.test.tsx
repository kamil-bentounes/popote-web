import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { creeRouteur } from '../../router'
import { composants } from '../../textes/composants'
import { navigation } from '../../textes/navigation'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { plain } from '../../test/plain'
import { MotionProvider } from '../../ui/MotionProvider'

const textes = settings.remembered

// Le routeur réel, l'arbre de routes réel et le client réel : seul le réseau est simulé.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  vi.useRealTimers()
})
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

type Genre = 'unit_weight' | 'ingredient_word' | 'step_duration' | 'aisle_order'
interface Chose {
  id: string
  genre: Genre
}

const POT = { id: 'a1', genre: 'unit_weight', scope: 'household', food_id: 'f-1', food_name: '<b>Yaourt</b> nature', unit: 'pot', grams: 125, kind: 'container', in_use: false } as const
const OIGNON = { id: 'a2', genre: 'unit_weight', scope: 'household', food_id: 'f-2', food_name: 'Oignon', unit: 'pièce', grams: 110.5, kind: 'piece', in_use: true } as const
const DUREES = { id: 'd1', genre: 'step_duration', scope: 'household', observations: 3 } as const
// Les rayons arrivent par leur code ; `rayon_futur`, un rayon que l'API aurait ajouté depuis cette version de l'écran.
const MARCHE = { id: 'm1', genre: 'aisle_order', scope: 'household', store_name: 'Le marché', aisles: ['chilled', 'rayon_futur', 'produce'] } as const
// Le mot arrive tel que le foyer l'a écrit (`word`), à côté de sa forme comparable (`term`).
const CREME = { id: 'w1', genre: 'ingredient_word', scope: 'household', term: 'creme', word: 'Crème', food_id: 'f-3', food_name: 'Crème liquide 30 %' } as const
const TOUT: readonly Chose[] = [POT, OIGNON, DUREES, MARCHE]
// Ce que rend l'API, dans son ordre d'affichage.
const GENRES: readonly Genre[] = ['unit_weight', 'ingredient_word', 'step_duration', 'aisle_order']
const PEUT_TOUT_OUBLIER: Record<Genre, boolean> = { unit_weight: false, ingredient_word: false, step_duration: true, aisle_order: true }

const probleme = (status: number, code: string) =>
  HttpResponse.json({ type: `https://notre-popote.fr/problemes/${code}`, title: 'Refus', status, detail: '', instance: 'r1', code }, { status, headers: PROBLEME })

interface Envoi {
  methode: string
  url: string
  body: unknown
  key: string | null
}

/**
 * L'API de « ce que j'ai retenu », tenue à jour : un oubli retire la chose (ou le genre), son annulation la remet. `parPage` coupe chaque
 * genre en pages de cette taille ; `genresEnPlus` ajoute au résumé des genres que l'écran ne connaît pas ; `resume` peut remplacer la
 * réponse du résumé.
 */
function api({ choses = TOUT, parPage = 100, genresEnPlus = [] as object[], resume = (): Response | undefined => undefined } = {}) {
  let retenues = [...choses]
  const oublis = new Map<string, readonly Chose[]>()
  const envois: Envoi[] = []
  const lectures = { resume: 0 }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(SAM)),
    // La carte « Aide et bugs » lit « Mes signalements » : son point vert.
    http.get(`${API}/me/bug-reports`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/household/kitchen`, () => HttpResponse.json({ version: 1, configured: true, supplement: null, appliances: [] })),
    http.get(`${API}/me/placement-settings`, () => HttpResponse.json({ fill_meals: null })),
    http.get(`${API}/foods`, () => HttpResponse.json({ items: [], next_cursor: null })),
    // « De toi » se lit sur la même page ; ses tests sont dans `about-you.test.tsx`.
    http.get(`${API}/assistant/faits`, () => HttpResponse.json({ facts: [] })),
    http.get(`${API}/me/habits`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/me/remembered`, () => {
      lectures.resume += 1
      const remplacee = resume()
      if (remplacee) return remplacee
      const genres = GENRES.map((genre) => ({ genre, scope: 'household', count: retenues.filter((chose) => chose.genre === genre).length, can_forget_all: PEUT_TOUT_OUBLIER[genre] })).filter(
        ({ count }) => count > 0,
      )
      return HttpResponse.json({ total: retenues.length, genres: [...genres, ...genresEnPlus] })
    }),
    http.get(`${API}/me/remembered/:genre`, ({ params, request }) => {
      const du = retenues.filter((chose) => chose.genre === params.genre)
      const debut = Number(new URL(request.url).searchParams.get('cursor') ?? 0)
      const fin = debut + parPage
      return HttpResponse.json({ items: du.slice(debut, fin), next_cursor: fin < du.length ? String(fin) : null })
    }),
    http.post(`${API}/me/forgettings`, async ({ request }) => {
      const body = (await request.json()) as { id: string; genre: string; item_id: string | null }
      envois.push({ methode: 'POST', url: new URL(request.url).pathname, body, key: request.headers.get('Idempotency-Key') })
      const oubliees = retenues.filter((chose) => chose.genre === body.genre && (body.item_id === null || chose.id === body.item_id))
      if (oubliees.length === 0) return probleme(404, 'element_introuvable')
      retenues = retenues.filter((chose) => !oubliees.includes(chose))
      oublis.set(body.id, oubliees)
      return HttpResponse.json(
        { id: body.id, count: oubliees.length, undo_until: '2026-11-20T18:00:10Z' },
        { status: 201, headers: { Location: `/api/v1/me/forgettings/${body.id}` } },
      )
    }),
    http.delete(`${API}/me/forgettings/:id`, ({ params, request }) => {
      envois.push({ methode: 'DELETE', url: new URL(request.url).pathname, body: null, key: request.headers.get('Idempotency-Key') })
      const remises = oublis.get(String(params.id))
      if (remises === undefined) return probleme(404, 'oubli_introuvable')
      oublis.delete(String(params.id))
      retenues = choses.filter((chose) => retenues.includes(chose) || remises.includes(chose))
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return { envois, lectures }
}

function monte(adresse = '/reglages/cuisine/retenu') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [adresse] }) })
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { ...rendu, routeur }
}

const titre = () => screen.findByRole('heading', { name: textes.title, level: 1 })
const deVous = () => screen.getByRole('region', { name: textes.household })
const lignes = () =>
  within(deVous())
    .queryAllByRole('listitem')
    .map((ligne) => ligne.firstChild?.textContent)
const LIGNE_POT = textes.unitWeight('<b>Yaourt</b> nature', 'pot', 125)
const LIGNE_OIGNON = textes.unitWeight('Oignon', 'pièce', 110.5)
const LIGNE_MARCHE = 'Le marché\u202f: Frais, puis Fruits et légumes'
const croix = (ligne: string) => screen.getByRole('button', { name: textes.forget(ligne) })
const annonce = (phrase: string) => waitFor(() => expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(phrase))
const OUBLIE = `${textes.forgotten.strong} ${textes.forgotten.after}`

describe('« Ce que j’ai retenu » sur « La cuisine »', () => {
  const resume = () => screen.findByRole('region', { name: textes.title })

  it('dit le nombre que rend l’API, et « Voir » ouvre la page', async () => {
    api()
    const { routeur } = monte('/reglages/cuisine')
    const bloc = await resume()
    expect(await within(bloc).findByText(textes.count(4))).toBeVisible()
    await userEvent.click(within(bloc).getByRole('link', { name: textes.seeAll }))
    expect(await titre()).toBeVisible()
    expect(routeur.state.location.pathname).toBe('/reglages/cuisine/retenu')
  })

  it('sans rien de retenu, le dit au lieu de « 0 chose »', async () => {
    api({ choses: [] })
    monte('/reglages/cuisine')
    const bloc = await resume()
    expect(await within(bloc).findByText(textes.nothing)).toBeVisible()
    expect(within(bloc).queryByText(/chose/)).toBeNull()
  })

  it('une lecture en échec n’écrit pas « 0 chose » : elle le dit, la cuisine reste, et « Réessayer » relit', async () => {
    let enPanne = true
    const { lectures } = api({ resume: () => (enPanne ? probleme(500, 'erreur_interne') : undefined) })
    monte('/reglages/cuisine')
    const bloc = await resume()
    expect(await within(bloc).findByText(textes.readFailed)).toBeVisible()
    expect(within(bloc).queryByText(/chose/)).toBeNull()
    expect(screen.getByRole('heading', { name: settings.cards.kitchen, level: 1 })).toBeVisible()
    enPanne = false
    const avant = lectures.resume
    await userEvent.click(within(bloc).getByRole('button', { name: textes.retry }))
    expect(await within(bloc).findByText(textes.count(4))).toBeVisible()
    expect(lectures.resume).toBe(avant + 1)
  })
})

describe('« Ce que j’ai retenu », la page', () => {
  it('montre ce que rend l’API, genre par genre et dans son ordre, les rayons par leur nom, le HTML d’un nom comme du texte, et passe axe', async () => {
    api()
    const { container } = monte()
    expect(await titre()).toBeVisible()
    expect(document.title).toBe(navigation.titreRetenu)
    expect(screen.getByText(textes.intro.strong)).toBeVisible()
    expect(lignes()).toEqual([LIGNE_POT, LIGNE_OIGNON, textes.stepDurations, LIGNE_MARCHE])
    expect(within(deVous()).getAllByRole('heading', { level: 3 }).map((titreDeGenre) => titreDeGenre.textContent)).toEqual([textes.genres.unit_weight, textes.genres.aisle_order])
    expect(container.querySelector('main b')).toBeNull()
    await verifieAxe(container)
  })

  it('« Tout oublier » n’est offert qu’aux genres que l’API permet, et la ligne des durées n’a que lui', async () => {
    api()
    monte()
    await titre()
    expect(screen.getByRole('button', { name: textes.forgetAllOf(textes.genres.aisle_order) })).toBeVisible()
    expect(screen.queryByRole('button', { name: textes.forgetAllOf(textes.genres.unit_weight) })).toBeNull()
    expect(screen.getByRole('button', { name: textes.forgetAllOf(textes.stepDurations) })).toBeVisible()
    expect(screen.queryByRole('button', { name: textes.forget(textes.stepDurations) })).toBeNull()
  })

  it('l’aliment d’un mot des recettes a sa ligne et sa croix, sans « Tout oublier » que l’API refuse', async () => {
    const { envois } = api({ choses: [...TOUT, CREME] })
    monte()
    await titre()
    expect(lignes()).toEqual([LIGNE_POT, LIGNE_OIGNON, 'Crème, c’est Crème liquide 30 %', textes.stepDurations, LIGNE_MARCHE])
    expect(within(deVous()).getAllByRole('heading', { level: 3 }).map((titreDeGenre) => titreDeGenre.textContent)).toEqual([
      textes.genres.unit_weight,
      'Les mots des recettes',
      textes.genres.aisle_order,
    ])
    expect(screen.queryByRole('button', { name: 'Tout oublier\u202f: Les mots des recettes' })).toBeNull()
    await userEvent.click(croix('Crème, c’est Crème liquide 30 %'))
    await waitFor(() => expect(lignes()).toEqual([LIGNE_POT, LIGNE_OIGNON, textes.stepDurations, LIGNE_MARCHE]))
    expect(envois).toEqual([
      { methode: 'POST', url: '/api/v1/me/forgettings', body: { id: expect.stringMatching(UUID), genre: 'ingredient_word', item_id: 'w1' }, key: expect.stringMatching(/^".+"$/) },
    ])
  })

  it('un genre que l’écran ne connaît pas n’est pas montré', async () => {
    api({ genresEnPlus: [{ genre: 'bank_label', scope: 'household', count: 2, can_forget_all: true }] })
    monte()
    await titre()
    expect(lignes()).toEqual([LIGNE_POT, LIGNE_OIGNON, textes.stepDurations, LIGNE_MARCHE])
    expect(within(deVous()).getAllByRole('heading', { level: 3 })).toHaveLength(2)
  })

  it('rien de retenu : Popote le dit, sans partie « De vous »', async () => {
    api({ choses: [] })
    monte()
    await titre()
    expect(screen.getByText(textes.nothing)).toBeVisible()
    expect(screen.queryByText(textes.intro.strong)).toBeNull()
    expect(screen.queryByRole('region', { name: textes.household })).toBeNull()
  })

  it('une lecture en échec ne montre pas une page vide', async () => {
    api({ resume: () => probleme(500, 'erreur_interne') })
    monte()
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByText(textes.nothing)).toBeNull()
    expect(screen.queryByRole('region', { name: textes.household })).toBeNull()
  })

  it('« Voir plus » lit la page suivante d’un genre et l’ajoute', async () => {
    api({ parPage: 1 })
    monte()
    await titre()
    expect(lignes()).toEqual([LIGNE_POT, textes.stepDurations, LIGNE_MARCHE])
    await userEvent.click(screen.getByRole('button', { name: textes.more }))
    await waitFor(() => expect(lignes()).toEqual([LIGNE_POT, LIGNE_OIGNON, textes.stepDurations, LIGNE_MARCHE]))
    expect(screen.queryByRole('button', { name: textes.more })).toBeNull()
  })

  it('le retour mène à « La cuisine »', async () => {
    api()
    const { routeur } = monte()
    await titre()
    await userEvent.click(screen.getByRole('link', { name: textes.back }))
    await screen.findByRole('heading', { name: settings.cards.kitchen, level: 1 })
    expect(routeur.state.location.pathname).toBe('/reglages/cuisine')
  })

  it('la croix oublie cette chose seule (identifiant et clé neufs) : la ligne s’en va, Popote le dit, le focus passe à la ligne suivante', async () => {
    const { envois } = api()
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    await waitFor(() => expect(lignes()).toEqual([LIGNE_OIGNON, textes.stepDurations, LIGNE_MARCHE]))
    expect(envois).toEqual([
      { methode: 'POST', url: '/api/v1/me/forgettings', body: { id: expect.stringMatching(UUID), genre: 'unit_weight', item_id: 'a1' }, key: expect.stringMatching(/^".+"$/) },
    ])
    await annonce(OUBLIE)
    expect(croix(LIGNE_OIGNON)).toHaveFocus()
  })

  it('la dernière ligne d’un genre oubliée, le focus passe à la précédente', async () => {
    api()
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_OIGNON))
    await waitFor(() => expect(screen.queryByText(plain(LIGNE_OIGNON))).toBeNull())
    expect(croix(LIGNE_POT)).toHaveFocus()
  })

  it('la seule ligne d’un genre oubliée, le focus va au titre', async () => {
    api()
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_MARCHE))
    await waitFor(() => expect(screen.queryByText(plain(LIGNE_MARCHE))).toBeNull())
    expect(screen.getByRole('heading', { name: textes.title, level: 1 })).toHaveFocus()
  })

  it('« Annuler » dans les 10 secondes remet la chose : le même oubli est annulé, la ligne revient avec le focus, « C’est remis. »', async () => {
    const { envois } = api()
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    await waitFor(() => expect(screen.queryByText(plain(LIGNE_POT))).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: composants.annuler }))
    await waitFor(() => expect(lignes()).toEqual([LIGNE_POT, LIGNE_OIGNON, textes.stepDurations, LIGNE_MARCHE]))
    const [oubli, annulation] = envois
    expect(annulation).toEqual({ methode: 'DELETE', url: `/api/v1/me/forgettings/${(oubli?.body as { id?: string } | undefined)?.id}`, body: null, key: null })
    await annonce(textes.undone)
    expect(screen.queryByRole('button', { name: composants.annuler })).toBeNull()
    await waitFor(() => expect(croix(LIGNE_POT)).toHaveFocus())
  })

  it('après 10 secondes, « Annuler » n’est plus là et la chose reste oubliée', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] })
    const { envois } = api()
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    const annuler = await screen.findByRole('button', { name: composants.annuler })
    act(() => void vi.advanceTimersByTime(9_900))
    expect(annuler).toBeVisible()
    act(() => void vi.advanceTimersByTime(200))
    expect(screen.queryByRole('button', { name: composants.annuler })).toBeNull()
    expect(envois.map(({ methode }) => methode)).toEqual(['POST'])
    expect(screen.queryByText(plain(LIGNE_POT))).toBeNull()
  })

  it('« Annuler » qui a le focus quand les 10 secondes passent : le focus va au titre', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] })
    api()
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    const annuler = await screen.findByRole('button', { name: composants.annuler })
    act(() => annuler.focus())
    act(() => void vi.advanceTimersByTime(10_000))
    expect(screen.getByRole('heading', { name: textes.title, level: 1 })).toHaveFocus()
  })

  it('« Annuler » touché juste avant la fin des 10 secondes reste là jusqu’à la réponse de l’API', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] })
    api()
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    const annuler = await screen.findByRole('button', { name: composants.annuler })
    let repondre = () => {}
    serveur.use(
      http.delete(`${API}/me/forgettings/:id`, async () => {
        await new Promise<void>((resolve) => (repondre = resolve))
        return new HttpResponse(null, { status: 204 })
      }),
    )
    act(() => void vi.advanceTimersByTime(9_000))
    await userEvent.click(annuler)
    await waitFor(() => expect(annuler).toHaveAttribute('aria-busy', 'true'))
    act(() => void vi.advanceTimersByTime(2_000))
    expect(annuler).toBeInTheDocument()
    expect(annuler).toHaveAttribute('aria-busy', 'true')
    repondre()
    await annonce(textes.undone)
  })

  it.each([
    ['annulation_expiree', textes.tooLate],
    ['deja_reappris', textes.relearned],
    ['source_disparue', textes.gone],
  ])('« Annuler » refusé (%s) : Popote dit pourquoi, et « Annuler » s’en va', async (code, phrase) => {
    api()
    serveur.use(http.delete(`${API}/me/forgettings/:id`, () => probleme(409, code)))
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    await userEvent.click(await screen.findByRole('button', { name: composants.annuler }))
    expect(await screen.findByRole('alert')).toHaveTextContent(plain(phrase))
    expect(screen.queryByRole('button', { name: composants.annuler })).toBeNull()
  })

  it('un double appui sur la croix n’oublie qu’une fois, et les autres croix attendent la réponse', async () => {
    const { envois } = api()
    serveur.use(
      http.post(`${API}/me/forgettings`, async ({ request }) => {
        const body = (await request.json()) as { id: string }
        envois.push({ methode: 'POST', url: '', body, key: null })
        await delay(300)
        return HttpResponse.json({ id: body.id, count: 1, undo_until: '2026-11-20T18:00:10Z' }, { status: 201 })
      }),
    )
    monte()
    await titre()
    const bouton = croix(LIGNE_POT)
    // Les deux appuis dans le même instant : l'écran n'a pas encore redessiné la croix occupée.
    act(() => {
      bouton.click()
      bouton.click()
    })
    await waitFor(() => expect(croix(LIGNE_OIGNON)).toHaveAttribute('aria-disabled', 'true'))
    await userEvent.click(croix(LIGNE_OIGNON))
    await annonce(OUBLIE)
    expect(envois).toHaveLength(1)
  })

  it('deux oublis de suite sont annoncés deux fois : la région se vide pendant le second', async () => {
    api()
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    await annonce(OUBLIE)
    serveur.use(
      http.post(`${API}/me/forgettings`, async () => {
        await delay('infinite')
        return HttpResponse.json({})
      }),
    )
    await userEvent.click(croix(LIGNE_OIGNON))
    await waitFor(() => expect(screen.getAllByRole('status').map((region) => region.textContent)).not.toContain(OUBLIE))
  })

  it('« Tout oublier » de l’ordre des rayons oublie le genre entier (« Annuler » rend le focus à sa première ligne) ; celui des durées, sa seule ligne', async () => {
    const { envois } = api()
    monte()
    await titre()
    await userEvent.click(screen.getByRole('button', { name: textes.forgetAllOf(textes.genres.aisle_order) }))
    await waitFor(() => expect(screen.queryByText(plain(LIGNE_MARCHE))).toBeNull())
    expect(screen.getByRole('heading', { name: textes.title, level: 1 })).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: composants.annuler }))
    await waitFor(() => expect(croix(LIGNE_MARCHE)).toHaveFocus())
    await userEvent.click(screen.getByRole('button', { name: textes.forgetAllOf(textes.stepDurations) }))
    await waitFor(() => expect(screen.queryByText(textes.stepDurations)).toBeNull())
    expect(envois.map(({ body }) => body)).toEqual([
      { id: expect.stringMatching(UUID), genre: 'aisle_order', item_id: null },
      null,
      { id: expect.stringMatching(UUID), genre: 'step_duration', item_id: 'd1' },
    ])
  })

  it('un oubli refusé : Popote dit pourquoi, la ligne reste, rien à annuler', async () => {
    api()
    serveur.use(http.post(`${API}/me/forgettings`, () => probleme(500, 'erreur_interne')))
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.getByText(plain(LIGNE_POT))).toBeVisible()
    expect(screen.queryByRole('button', { name: composants.annuler })).toBeNull()
  })

  it('une chose que l’autre a déjà oubliée : Popote le dit, sans erreur ni « Annuler »', async () => {
    api()
    serveur.use(http.post(`${API}/me/forgettings`, () => probleme(404, 'element_introuvable')))
    monte()
    await titre()
    await userEvent.click(croix(LIGNE_POT))
    await annonce(textes.alreadyForgotten)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: composants.annuler })).toBeNull()
  })
})
