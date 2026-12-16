/// <reference types="node" />
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  RouterProvider,
  type AnyRoute,
} from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErreurRoute } from '../etats/ErreurRoute'
import { etats } from '../textes/etats'
import { session } from '../textes/session'
import { creeRouteur, optionsDuRouteur } from '../router'
import { verifieAxe } from '../test/axe'
import { MotionProvider } from '../ui/MotionProvider'
import { Route as racineReelle } from './__root'

// `/` est l'accueil, qui lit la session : ici, personne n'est connecté (la garde a ses tests dans `garde-de-session.test.tsx`).
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() =>
  serveur.use(http.get('http://localhost:3000/api/v1/me', () => HttpResponse.json({ title: 'x' }, { status: 401, headers: { 'Content-Type': 'application/problem+json' } }))),
)
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

// Un texte du catalogue qui, sur demande, lève : c'est ce qui fait échouer le VRAI composant de `/entrer`
// (chargé à la demande), sans toucher à son code.
const panne = vi.hoisted(() => ({ entrer: false }))
vi.mock('../textes/entrer', async (importOriginal) => {
  const original = await importOriginal<typeof import('../textes/entrer')>()
  return {
    entrer: new Proxy(original.entrer, {
      get(cible, cle) {
        if (cle === 'marque' && panne.entrer) throw new Error('secret-entrer')
        return cible[cle as keyof typeof cible]
      },
    }),
  }
})

// Monté comme `main.tsx` le monte : en StrictMode (les effets s'exécutent deux fois).
function affiche(routeur: ReturnType<typeof creeRouteur>) {
  return render(
    <StrictMode>
      <QueryClientProvider client={routeur.options.context.queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}

function monte(adresse = '/') {
  const history = createMemoryHistory({ initialEntries: [adresse] })
  const routeur = creeRouteur({ queryClient: new QueryClient(), history })
  return { routeur, history, ...affiche(routeur) }
}

/**
 * Un routeur sur une COPIE de la vraie racine (mêmes options : coque, focus, titre, frontières), avec
 * des routes de test en plus. Une copie, car `addChildren` modifie la racine : sur la vraie, il
 * changerait l'arbre de tous les tests suivants.
 */
function monteAvec(fabriques: Array<(racine: AnyRoute) => AnyRoute>, adresse: string) {
  const racine = createRootRouteWithContext<{ queryClient: QueryClient }>()({ ...racineReelle.options } as never)
  const history = createMemoryHistory({ initialEntries: [adresse] })
  const routeur = createRouter({
    ...optionsDuRouteur,
    routeTree: racine.addChildren(fabriques.map((fabrique) => fabrique(racine))),
    history,
    context: { queryClient: new QueryClient() },
  }) as unknown as ReturnType<typeof creeRouteur>
  return { routeur, history, ...affiche(routeur) }
}

const contenu = () => document.getElementById('contenu')
// La coque porte aussi la région du bandeau du réseau (vide) : l'état d'une route se lit dans son contenu.
const dansLeContenu = () => within(screen.getByRole('main'))

describe('le routeur', () => {
  it('mène « / » à « /entrer » quand personne n’est connecté', async () => {
    const { routeur } = monte('/')
    await screen.findByRole('heading', { level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
  })

  it('pose le titre de la route dans document.title', async () => {
    monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    await waitFor(() => expect(document.title).toBe('Entrer · Popote'))
  })

  it('n’a aucune violation axe sur « /entrer »', async () => {
    const { container } = monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('« Entrer » après une session expirée', () => {
  it('dit « Ta session a expiré » dans la seule région de l’écran, et seulement avec `raison=expiree`', async () => {
    monte('/entrer?raison=expiree')
    await screen.findByRole('main')
    expect(await dansLeContenu().findByRole('status')).toHaveTextContent(session.expiree)
    expect(dansLeContenu().getAllByRole('status')).toHaveLength(1)
  })

  it('ne dit rien de tel sans la raison, ni avec une raison inconnue', async () => {
    const { unmount } = monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    expect(dansLeContenu().queryByRole('status')).toBeNull()
    unmount()
    monte('/entrer?raison=autre')
    await screen.findByRole('heading', { level: 1 })
    expect(dansLeContenu().queryByRole('status')).toBeNull()
  })

  it('n’a aucune violation axe', async () => {
    const { container } = monte('/entrer?raison=expiree')
    await screen.findByRole('main')
    await dansLeContenu().findByRole('status')
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('la coque', () => {
  it('met le lien d’évitement en premier dans l’ordre de tabulation et lui fait mener le focus à #contenu', async () => {
    const user = userEvent.setup()
    monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    await user.tab()
    expect(screen.getByRole('link', { name: 'Aller au contenu' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(contenu()).toHaveFocus()
  })

  it('contient le lien d’évitement et le contenu dans #coque, hors de laquelle se trouve le lieu des états transverses', async () => {
    monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    const coque = document.getElementById('coque')
    expect(coque).not.toBeNull()
    expect(coque).toContainElement(screen.getByRole('link', { name: 'Aller au contenu' }))
    expect(coque).toContainElement(screen.getByRole('main'))
    expect(document.getElementById('transverses')).not.toBeNull()
    expect(coque).not.toContainElement(document.getElementById('transverses'))
  })

  it('supprime l’anneau de focus du conteneur #contenu : un conteneur n’est pas un contrôle', () => {
    // Vitest ne traite pas le CSS (`?raw` rend une chaîne vide) : on lit le fichier.
    const css = readFileSync(resolve(process.cwd(), 'src/styles/base.css'), 'utf8')
    expect(css).toMatch(/main\[tabindex="-1"\]:focus\s*\{\s*outline:\s*none/)
  })
})

describe('le focus à la navigation', () => {
  it('ne se déplace pas au premier chargement', async () => {
    monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    expect(contenu()).not.toHaveFocus()
  })

  it('ne se déplace pas à la redirection de « / » vers « /entrer »', async () => {
    const { routeur } = monte('/')
    await screen.findByRole('heading', { level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
    expect(contenu()).not.toHaveFocus()
  })

  it('passe à #contenu quand on suit un vrai lien vers un autre chemin', async () => {
    const user = userEvent.setup()
    const { routeur } = monte('/inexistant')
    await screen.findByRole('heading', { name: 'Page introuvable' })
    await user.click(screen.getByRole('link', { name: 'Retour à l’accueil' }))
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(routeur.state.location.pathname).toBe('/entrer')
    expect(contenu()).toHaveFocus()
  })

  it('passe à #contenu sans faire défiler la page : le bandeau du réseau, au-dessus du contenu, reste à l’écran', async () => {
    const user = userEvent.setup()
    monte('/inexistant')
    await screen.findByRole('heading', { name: 'Page introuvable' })
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    await user.click(screen.getByRole('link', { name: 'Retour à l’accueil' }))
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(contenu()).toHaveFocus()
    // happy-dom ne fait rien défiler : on regarde comment le focus est demandé.
    const surLeContenu = focus.mock.contexts.flatMap((element, rang) => (element === contenu() ? [focus.mock.calls[rang]] : []))
    expect(surLeContenu).toEqual([[{ preventScroll: true }]])
    focus.mockRestore()
  })

  it('passe à #contenu au retour arrière dans l’historique', async () => {
    const { history } = monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    await act(async () => history.push('/inexistant'))
    await screen.findByRole('heading', { name: 'Page introuvable' })
    ;(document.activeElement as HTMLElement).blur()
    await act(async () => history.back())
    await screen.findByRole('heading', { name: 'Popote', level: 1 })
    expect(contenu()).toHaveFocus()
  })

  it('ne se déplace pas quand seul un paramètre de recherche change', async () => {
    const { history } = monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    await act(async () => history.push('/entrer?retour=%2F'))
    await waitFor(() => expect(history.location.search).toContain('retour'))
    expect(contenu()).not.toHaveFocus()
  })

  it('ne se déplace pas quand seul le fragment change', async () => {
    const { history } = monte('/entrer')
    await screen.findByRole('heading', { level: 1 })
    await act(async () => history.push('/entrer#ancre'))
    await waitFor(() => expect(history.location.hash).toBe('#ancre'))
    expect(contenu()).not.toHaveFocus()
  })

  it('n’arrive qu’une fois le nouveau contenu affiché, pas au début de la navigation', async () => {
    let finDuChargement!: () => void
    const attente = new Promise<void>((fin) => (finDuChargement = fin))
    const lent = (racine: AnyRoute) => createRoute({
      getParentRoute: () => racine,
      path: '/lent',
      head: () => ({ meta: [{ title: 'Lent · Popote' }] }),
      loader: () => attente,
      errorComponent: ErreurRoute,
      component: () => <h1>Chargé</h1>,
    })
    const { history } = monteAvec([lent], '/depart')
    await screen.findByRole('heading', { name: 'Page introuvable' })
    await act(async () => history.push('/lent'))
    expect(contenu()).not.toHaveFocus()
    await act(async () => finDuChargement())
    await screen.findByRole('heading', { name: 'Chargé' })
    expect(contenu()).toHaveFocus()
  })

  describe('pendant le tout premier chargement', () => {
    // Une arrivée lente : l'écran d'attente est là, son chargement n'est pas fini quand l'utilisateur part ailleurs.
    const arriveeLente = () => {
      let finDuChargement!: () => void
      const attente = new Promise<void>((fin) => (finDuChargement = fin))
      const fabrique = (racine: AnyRoute) => createRoute({
        getParentRoute: () => racine,
        path: '/lent',
        loader: () => attente,
        errorComponent: ErreurRoute,
        component: () => <h1>Chargé</h1>,
      })
      return { fabrique, finDuChargement: () => finDuChargement() }
    }

    it('passe à #contenu quand une navigation part vers un autre chemin : elle n’est pas le premier chargement', async () => {
      const { fabrique, finDuChargement } = arriveeLente()
      const { history, routeur } = monteAvec([fabrique], '/lent')
      await screen.findByText(etats.chargement)
      await act(async () => history.push('/ailleurs'))
      await screen.findByRole('heading', { name: 'Page introuvable' })
      expect(routeur.state.resolvedLocation?.pathname).toBe('/ailleurs')
      await waitFor(() => expect(contenu()).toHaveFocus())
      await act(async () => finDuChargement())
    })

    it('ne se déplace pas quand la navigation ne change que la recherche', async () => {
      const { fabrique, finDuChargement } = arriveeLente()
      const { history, routeur } = monteAvec([fabrique], '/lent')
      await screen.findByText(etats.chargement)
      await act(async () => history.push('/lent?vue=liste'))
      await act(async () => finDuChargement())
      await screen.findByRole('heading', { name: 'Chargé' })
      expect(routeur.state.resolvedLocation?.searchStr).toBe('?vue=liste')
      expect(contenu()).not.toHaveFocus()
    })
  })
})

describe('une route inconnue', () => {
  it('rend la page « introuvable » dans la coque : le lien d’évitement est encore là', async () => {
    monte('/inexistant')
    await screen.findByRole('heading', { name: 'Page introuvable' })
    expect(screen.getByRole('link', { name: 'Aller au contenu' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('heading', { name: 'Page introuvable' }))
  })

  it('a son propre titre de document (WCAG 2.4.2)', async () => {
    monte('/inexistant')
    await screen.findByRole('heading', { name: 'Page introuvable' })
    await waitFor(() => expect(document.title).toBe('Page introuvable · Popote'))
  })

  it('n’a aucune violation axe', async () => {
    const { container } = monte('/inexistant')
    await screen.findByRole('heading', { name: 'Page introuvable' })
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('les écrans où Popote emmène', () => {
  // Le contrat nomme chacun par « le chemin de l'écran dans le front » (`ScreenId`) : un chemin qu'aucune route ne porte mènerait au 404.
  it('chaque `ScreenId` du contrat est l’adresse d’une route', () => {
    const contract = JSON.parse(readFileSync(resolve(process.cwd(), 'contrat/openapi.json'), 'utf8')) as { components: { schemas: { ScreenId: { enum: string[] } } } }
    const paths = new Set(Object.keys(creeRouteur({ queryClient: new QueryClient(), history: createMemoryHistory() }).routesByPath))
    const screens = contract.components.schemas.ScreenId.enum
    expect(screens.length).toBeGreaterThan(10)
    expect(screens.filter((screen) => !paths.has(screen))).toEqual([])
  })
})

describe('chaque route déclare sa frontière d’erreur et son titre', () => {
  it('à l’exécution : un errorComponent et un titre sur toute route sauf la racine', () => {
    const routeur = creeRouteur({ queryClient: new QueryClient(), history: createMemoryHistory() })
    const routes = Object.entries(routeur.routesById).filter(([id]) => id !== '__root__')
    expect(routes.length).toBeGreaterThanOrEqual(3)
    for (const [id, route] of routes) {
      expect(route.options.errorComponent, `errorComponent de ${id}`).toBeTruthy()
      const titres = route.options.head?.({} as never)?.meta?.filter((m: Record<string, unknown>) => 'title' in m) ?? []
      expect(titres.length, `titre de ${id}`).toBeGreaterThan(0)
    }
  })

  // `autoCodeSplitting` remplace l'errorComponent par un enveloppeur toujours « vrai » : le test
  // précédent ne verrait pas un `() => null`. Celui-ci lit le source de chaque route. `SessionRouteError` et `DraftRouteError` disent la
  // session ou le brouillon introuvable et rendent toute autre erreur à `ErreurRoute`.
  it('dans le source : `errorComponent: ErreurRoute` (ou `SessionRouteError`, `DraftRouteError`) et `head` sur chaque fichier de route', () => {
    const dossier = resolve(process.cwd(), 'src/routes')
    const fichiers = readdirSync(dossier).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.') && f !== '__root.tsx')
    expect(fichiers.length).toBeGreaterThanOrEqual(3)
    for (const fichier of fichiers) {
      const source = readFileSync(resolve(dossier, fichier), 'utf8')
      expect(source, `errorComponent de ${fichier}`).toMatch(/errorComponent: (ErreurRoute|SessionRouteError|DraftRouteError),/)
      expect(source, `head de ${fichier}`).toMatch(/head: \(\) =>/)
    }
  })

  // La configuration des routes (titre compris) est dans le paquet d'entrée, que toutes les pages chargent : un objet de textes importé
  // pour un titre y viendrait entier. Les titres sont dans `navigation.ts`.
  it('dans le source : une route ne lit ses textes que dans `navigation.ts`', () => {
    const dossier = resolve(process.cwd(), 'src/routes')
    for (const fichier of readdirSync(dossier).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))) {
      const source = readFileSync(resolve(dossier, fichier), 'utf8')
      expect(source, `textes de ${fichier}`).not.toMatch(/from '\.\.\/textes\/(?!navigation')/)
    }
  })
})

describe('les frontières d’erreur attrapent, à chaque phase, sans rien montrer du texte reçu', () => {
  const routeDeTest = (chemin: string, options: object) => (racine: AnyRoute) =>
    createRoute({
      getParentRoute: () => racine,
      path: chemin,
      head: () => ({ meta: [{ title: `${chemin} · Popote` }] }),
      errorComponent: ErreurRoute,
      component: () => <h1>Contenu de {chemin}</h1>,
      ...options,
    })

  it.each([
    ['beforeLoad', 'secret-avant', { beforeLoad: () => { throw new Error('secret-avant') } }],
    ['loader', 'secret-chargeur', { loader: () => { throw new Error('secret-chargeur') } }],
    ['rendu', 'secret-rendu', { component: () => { throw new Error('secret-rendu') } }],
  ])('%s : la frontière de la route s’affiche, la coque reste, aucun « %s »', async (_phase, secret, options) => {
    const { container } = monteAvec([routeDeTest('/panne', options)], '/panne')
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(screen.getByRole('link', { name: 'Aller au contenu' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('button', { name: 'Réessayer' }))
    expect(document.body).not.toHaveTextContent(secret)
    expect(await verifieAxe(container)).toEqual([])
  })

  it('« Réessayer » récupère une panne passagère du chargeur', async () => {
    const user = userEvent.setup()
    let appels = 0
    const route = routeDeTest('/passagere', {
      loader: () => {
        appels += 1
        if (appels === 1) throw new Error('secret-passager')
      },
    })
    monteAvec([route], '/passagere')
    await user.click(await screen.findByRole('button', { name: 'Réessayer' }))
    await screen.findByRole('heading', { name: 'Contenu de /passagere' })
    expect(appels).toBeGreaterThanOrEqual(2)
  })

  it('« Réessayer » garde le focus dans le contenu (le bouton disparaît pendant que la route se recharge : sans cela le focus tomberait sur `body`)', async () => {
    const user = userEvent.setup()
    const route = routeDeTest('/obstinee', { loader: () => { throw new Error('secret-obstine') } })
    monteAvec([route], '/obstinee')
    await user.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(contenu()).toHaveFocus()
    await screen.findByRole('button', { name: 'Réessayer' })
  })

  it('la VRAIE route /entrer : son composant qui plante est attrapé par sa frontière, puis « Réessayer » le récupère', async () => {
    const user = userEvent.setup()
    panne.entrer = true
    try {
      monte('/entrer')
      const reessayer = await screen.findByRole('button', { name: 'Réessayer' })
      expect(screen.getByRole('link', { name: 'Aller au contenu' })).toBeInTheDocument()
      expect(document.body).not.toHaveTextContent('secret-entrer')
      panne.entrer = false
      await user.click(reessayer)
      await screen.findByRole('heading', { name: 'Popote', level: 1 })
    } finally {
      panne.entrer = false
    }
  })
})

describe('la frontière d’une route enfant, et le chargement', () => {
  it('une erreur levée par une route enfant est attrapée par la frontière de CETTE route : la route parente reste affichée', async () => {
    const parente = (racine: AnyRoute) =>
      createRoute({
        getParentRoute: () => racine,
        id: 'parente',
        head: () => ({ meta: [{ title: 'Parente · Popote' }] }),
        errorComponent: () => <p>Frontière de la PARENTE</p>,
        component: () => (
          <>
            <p>Contenu de la parente</p>
            <Outlet />
          </>
        ),
      })
    const fabrique = (racine: AnyRoute) => {
      const p = parente(racine)
      const enfant = createRoute({
        getParentRoute: () => p,
        path: '/enfant',
        head: () => ({ meta: [{ title: 'Enfant · Popote' }] }),
        errorComponent: () => <p>Frontière de l’ENFANT</p>,
        component: () => {
          throw new Error('secret-enfant')
        },
      })
      return p.addChildren([enfant])
    }
    monteAvec([fabrique], '/enfant')
    await screen.findByText('Frontière de l’ENFANT')
    expect(screen.getByText('Contenu de la parente')).toBeInTheDocument()
    expect(screen.queryByText('Frontière de la PARENTE')).toBeNull()
    expect(document.body).not.toHaveTextContent('secret-enfant')
  })

  it('un `notFound()` levé par un chargeur montre la page « introuvable », avec SON titre de document (WCAG 2.4.2)', async () => {
    const route = (racine: AnyRoute) =>
      createRoute({
        getParentRoute: () => racine,
        path: '/recette',
        head: () => ({ meta: [{ title: 'Recette · Popote' }] }),
        errorComponent: ErreurRoute,
        loader: () => {
          throw notFound()
        },
        component: () => <h1>Une recette</h1>,
      })
    monteAvec([route], '/recette')
    await screen.findByRole('heading', { name: 'Page introuvable' })
    await waitFor(() => expect(document.title).toBe('Page introuvable · Popote'))
    // Le titre ne doit pas être repris par celui de la racine quand le routeur finit de se poser.
    await new Promise((fini) => setTimeout(fini, 300))
    expect(document.title).toBe('Page introuvable · Popote')
  })

  it('« Réessayer » montre l’attente aussitôt (le routeur n’attend pas 400 ms pour une route en erreur), puis la page, le focus restant dans le contenu', async () => {
    const user = userEvent.setup()
    let appels = 0
    const route = (racine: AnyRoute) =>
      createRoute({
        getParentRoute: () => racine,
        path: '/reprise',
        head: () => ({ meta: [{ title: 'Reprise · Popote' }] }),
        errorComponent: ErreurRoute,
        loader: async () => {
          appels += 1
          if (appels === 1) throw new Error('secret-reprise')
          await new Promise((fini) => setTimeout(fini, 100))
        },
        component: () => <h1>Contenu de /reprise</h1>,
      })
    monteAvec([route], '/reprise')
    await user.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(contenu()).toHaveFocus()
    expect(await dansLeContenu().findByRole('status')).toHaveTextContent('Un instant…')
    await screen.findByRole('heading', { name: 'Contenu de /reprise' })
    expect(contenu()).toHaveFocus()
  })

  describe('pendant qu’une route charge', () => {
    beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }))
    afterEach(() => void vi.useRealTimers())

    const lente = (fin: Promise<void>) => (racine: AnyRoute) =>
      createRoute({
        getParentRoute: () => racine,
        path: '/lente',
        head: () => ({ meta: [{ title: 'Lente · Popote' }] }),
        errorComponent: ErreurRoute,
        loader: () => fin,
        component: () => <h1>Chargée</h1>,
      })

    it('ne montre rien sous 400 ms, puis « Un instant… » dans une région `status`, qui s’efface quand la route est prête', async () => {
      let fin!: () => void
      const attente = new Promise<void>((resout) => (fin = resout))
      const { history } = monteAvec([lente(attente)], '/depart')
      await screen.findByRole('heading', { name: 'Page introuvable' })
      await act(async () => history.push('/lente'))
      await act(async () => void (await vi.advanceTimersByTimeAsync(150)))
      expect(dansLeContenu().queryByRole('status')).toBeNull()
      await act(async () => void (await vi.advanceTimersByTimeAsync(350)))
      expect(dansLeContenu().getByRole('status')).toHaveTextContent(etats.chargement)
      expect(screen.getByRole('main')).toContainElement(dansLeContenu().getByRole('status'))
      await act(async () => fin())
      await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
      await screen.findByRole('heading', { name: 'Chargée' })
      expect(dansLeContenu().queryByRole('status')).toBeNull()
    })

    it('est affiché 400 ms au moins une fois apparu (pas de clignotement)', async () => {
      let fin!: () => void
      const attente = new Promise<void>((resout) => (fin = resout))
      const { history } = monteAvec([lente(attente)], '/depart')
      await screen.findByRole('heading', { name: 'Page introuvable' })
      await act(async () => history.push('/lente'))
      await act(async () => void (await vi.advanceTimersByTimeAsync(450)))
      expect(dansLeContenu().getByRole('status')).toBeInTheDocument()
      await act(async () => fin())
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)))
      expect(dansLeContenu().getByRole('status')).toBeInTheDocument()
      await act(async () => void (await vi.advanceTimersByTimeAsync(400)))
      await screen.findByRole('heading', { name: 'Chargée' })
    })

    it('n’a aucune violation axe pendant le chargement', async () => {
      const attente = new Promise<void>(() => undefined)
      const { history, container } = monteAvec([lente(attente)], '/depart')
      await screen.findByRole('heading', { name: 'Page introuvable' })
      await act(async () => history.push('/lente'))
      await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
      expect(await verifieAxe(container)).toEqual([])
    })
  })
})
