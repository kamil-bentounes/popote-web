import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { ErreurApi, ErreurReseau, TropDeDemandes } from '../api/erreurs'
import { verifieAxe } from '../test/axe'
import { plain } from '../test/plain'
import { erreurs } from '../textes/erreurs'
import { etats, problemes } from '../textes/etats'
import { limite } from '../textes/limite'
import { evenements } from '../api/evenements'
import { AFFICHAGE_MIN_MS, reveil, SEUIL_MS } from './reveil'
import { trackError } from '../error-tracking/report'
import { ErreurEcran } from './ErreurEcran'

vi.mock('../error-tracking/report', () => ({ trackError: vi.fn<() => void>() }))

afterEach(() => vi.restoreAllMocks())

/** L'écran dans un vrai routeur (son lien « Retour à l'accueil » en a besoin), en mode strict comme `main.tsx`. */
function monte(erreur: unknown, reessayer: () => void = () => undefined) {
  const racine = createRootRoute()
  const accueil = createRoute({ getParentRoute: () => racine, path: '/', component: () => <ErreurEcran erreur={erreur} reessayer={reessayer} /> })
  const routeur = createRouter({ routeTree: racine.addChildren([accueil]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  return render(<StrictMode><RouterProvider router={routeur} /></StrictMode>)
}

const piege = new ErreurApi({
  status: 500,
  title: 'Internal Server Error',
  type: 'https://notre-popote.fr/problemes/erreur_interne',
  detail: 'NullPointerException at com.exemple.Service.execute(Service.java:42)',
  instance: 'req_a1b2c3',
})

describe('ErreurEcran', () => {
  it('une erreur de l’API montre la phrase de son `type` et la référence, sans un mot du `title` ni du `detail`', async () => {
    monte(piege)
    await screen.findByRole('alert')
    const alerte = screen.getByRole('alert')
    expect(alerte).toHaveTextContent(problemes.get('erreur_interne')!.phrase)
    expect(alerte).toHaveTextContent(plain(`${etats.reference} req_a1b2c3`))
    expect(document.body).not.toHaveTextContent(/NullPointer|Internal|Service\.java/)
  })

  it('une erreur de réseau montre la phrase du catalogue, sans référence', async () => {
    monte(new ErreurReseau('coupure', { cause: new TypeError('Failed to fetch') }))
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.reseau)
    expect(screen.getByRole('alert')).not.toHaveTextContent('référence')
    expect(document.body).not.toHaveTextContent('Failed to fetch')
  })

  it('une TypeError montre la phrase générique, sans son message ni aucun mot anglais', async () => {
    monte(new TypeError('x is undefined'))
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.inattendu)
    expect(document.body).not.toHaveTextContent(/undefined|TypeError/)
  })

  it('n’a qu’UNE région annoncée : l’alerte (la marmite est décorative, aucun `status`)', async () => {
    monte(piege)
    await screen.findByRole('alert')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryAllByRole('status')).toHaveLength(0)
  })

  it('l’alerte contient le titre et la phrase, non les boutons (ils ne sont pas annoncés avec elle)', async () => {
    monte(piege)
    const alerte = await screen.findByRole('alert')
    expect(within(alerte).getByRole('heading', { level: 1, name: etats.erreurTitre })).toBeInTheDocument()
    expect(within(alerte).queryByRole('button')).toBeNull()
    expect(within(alerte).queryByRole('link')).toBeNull()
  })

  it('« Réessayer » appelle `reessayer`, « Retour à l’accueil » est un lien vers « / »', async () => {
    const reessayer = vi.fn<() => void>()
    const user = userEvent.setup()
    monte(piege, reessayer)
    await user.click(await screen.findByRole('button', { name: etats.reessayer }))
    expect(reessayer).toHaveBeenCalledOnce()
    expect(screen.getByRole('link', { name: etats.retourAccueil })).toHaveAttribute('href', '/')
  })

  it('une erreur qu’on ne peut pas réessayer (403, 404) n’offre ni « Réessayer » ni l’aide, seulement le retour', async () => {
    monte(new ErreurApi({ status: 404, title: 'x', type: 'https://notre-popote.fr/problemes/introuvable', instance: 'req_a' }))
    const alerte = await screen.findByRole('alert')
    expect(alerte).toHaveTextContent(problemes.get('introuvable')!.phrase)
    expect(alerte).not.toHaveTextContent(etats.aide)
    expect(screen.queryByRole('button', { name: etats.reessayer })).toBeNull()
    expect(screen.getByRole('link', { name: etats.retourAccueil })).toBeInTheDocument()
  })

  it('le focus perdu à l’arrivée (le lien touché a disparu avec la page) va au titre, focalisable par le code', async () => {
    monte(piege)
    const titre = await screen.findByRole('heading', { level: 1, name: etats.erreurTitre })
    expect(titre).toHaveFocus()
    expect(titre).toHaveAttribute('tabindex', '-1')
  })

  it('un focus encore posé ailleurs y reste', async () => {
    const ailleurs = document.body.appendChild(document.createElement('button'))
    onTestFinished(() => ailleurs.remove())
    ailleurs.focus()
    monte(piege)
    await screen.findByRole('alert')
    expect(ailleurs).toHaveFocus()
  })

  it('une erreur qu’on peut réessayer montre l’aide et « Réessayer »', async () => {
    monte(piege)
    expect(await screen.findByRole('alert')).toHaveTextContent(etats.aide)
    expect(screen.getByRole('button', { name: etats.reessayer })).toBeInTheDocument()
  })

  it('une erreur `undefined` (un `throw undefined`) est journalisée aussi', async () => {
    const trace = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    monte(undefined)
    await screen.findByRole('alert')
    expect(trace.mock.calls.filter(([premier]) => premier === 'erreur de route :')).toEqual([['erreur de route :', 'sans référence']])
  })

  describe('une limite (429)', () => {
    const limitee = (retryApresS: number) => new TropDeDemandes({ status: 429, title: 'Too Many Requests', instance: 'req_limite', retryApresS })

    it('rend l’écran de la limite, non l’écran d’erreur : ni alerte, ni phrase générique, ni aide « Réessaie dans un instant »', async () => {
      monte(limitee(30))
      expect(await screen.findByRole('heading', { level: 1, name: limite.titre })).toBeInTheDocument()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(document.body).not.toHaveTextContent(erreurs.inattendu)
      expect(document.body).not.toHaveTextContent(etats.aide)
      expect(document.body).not.toHaveTextContent(etats.erreurTitre)
    })

    it.each([[30, '30 secondes'], [45, '45 secondes'], [3600, '1 heure']])('lit le `Retry-After` de l’erreur (%i s)', async (retryApresS, mots) => {
      monte(limitee(retryApresS))
      expect(await screen.findByText(limite.reessaieDans(mots))).toBeInTheDocument()
    })

    it('« Réessayer » attend, le retour à l’accueil est là, et une seule région annoncée', async () => {
      monte(limitee(30))
      await screen.findByRole('heading', { level: 1, name: limite.titre })
      expect(screen.getByRole('button', { name: etats.reessayer })).toHaveAttribute('aria-disabled', 'true')
      expect(screen.getByRole('link', { name: etats.retourAccueil })).toHaveAttribute('href', '/')
      expect(screen.getAllByRole('status')).toHaveLength(1)
    })

    it('n’a aucune violation axe', async () => {
      const { container } = monte(limitee(30))
      await screen.findByRole('heading', { level: 1, name: limite.titre })
      expect(await verifieAxe(container)).toEqual([])
    })
  })

  describe('sous l’écran de réveil', () => {
    let arrete: () => void
    beforeEach(() => {
      vi.useFakeTimers({ now: new Date('2026-11-14T10:00:00Z') })
      arrete = reveil.demarre()
    })
    afterEach(() => {
      arrete()
      vi.useRealTimers()
    })

    it('ne pose pas l’alerte tant que la coque est inerte (une alerte insérée sous un sous-arbre inerte n’est jamais annoncée), mais la pose à sa fermeture, le focus sur son titre', async () => {
      const requete = { id: 'a', methode: 'GET', chemin: '/api/v1/me' }
      act(() => evenements.emet('requete:debut', requete))
      await act(async () => void (await vi.advanceTimersByTimeAsync(SEUIL_MS)))
      monte(piege)
      await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
      expect(screen.queryByRole('alert')).toBeNull()
      act(() => evenements.emet('requete:fin', { ...requete, issue: 'coupure' }))
      await act(async () => void (await vi.advanceTimersByTimeAsync(AFFICHAGE_MIN_MS + 100)))
      expect(screen.getByRole('alert')).toHaveTextContent(problemes.get('erreur_interne')!.phrase)
      expect(screen.getByRole('heading', { level: 1, name: etats.erreurTitre })).toHaveFocus()
    })
  })

  it('journalise UNE fois, avec la référence seulement : ni message, ni pile, ni détail (même en mode strict)', async () => {
    const trace = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    monte(piege)
    await screen.findByRole('alert')
    const nos = trace.mock.calls.filter(([premier]) => premier === 'erreur de route :')
    expect(nos).toEqual([['erreur de route :', 'req_a1b2c3']])
    expect(JSON.stringify(trace.mock.calls)).not.toMatch(/NullPointer|Internal|Service\.java/)
  })

  it('signale l’erreur au suivi des erreurs UNE fois, avec sa référence (même en mode strict)', async () => {
    vi.mocked(trackError).mockClear()
    monte(piege)
    await screen.findByRole('alert')
    expect(trackError).toHaveBeenCalledExactlyOnceWith(piege, { mechanism: 'error-screen', reference: 'req_a1b2c3' })
  })

  it('journalise « sans référence » pour une erreur qui n’en a pas, jamais son message', async () => {
    const trace = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    monte(new Error('secret-journal'))
    await screen.findByRole('alert')
    const nos = trace.mock.calls.filter(([premier]) => premier === 'erreur de route :')
    expect(nos).toEqual([['erreur de route :', 'sans référence']])
    expect(JSON.stringify(trace.mock.calls)).not.toContain('secret-journal')
  })

  it.each([
    ['de l’API', piege],
    ['de réseau', new ErreurReseau('delai', { cause: null })],
    ['inattendue', new Error('x')],
  ])('n’a aucune violation axe (erreur %s)', async (_nom, erreur) => {
    const { container } = monte(erreur)
    await screen.findByRole('alert')
    expect(await verifieAxe(container)).toEqual([])
  })
})
