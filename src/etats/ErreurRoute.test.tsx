import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { onlineManager } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSaisieEnCours } from '../pwa/saisie-en-cours'
import { ErreurRoute } from './ErreurRoute'

const ECHEC_DE_CHARGEMENT = 'Importing a module script failed.'
const DERNIER_RECHARGEMENT = 'popote:rechargement-apres-deploiement'
const MAINTENANT = Date.parse('2026-12-14T11:27:00+01:00')

function monteAvecErreur(erreur: Error) {
  const racine = createRootRoute()
  const panne = createRoute({
    getParentRoute: () => racine,
    path: '/',
    component: () => {
      throw erreur
    },
    errorComponent: ErreurRoute,
  })
  const routeur = createRouter({
    routeTree: racine.addChildren([panne]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const invalide = vi.spyOn(routeur, 'invalidate')
  render(<RouterProvider router={routeur} />)
  return { invalide }
}

function rechargementSurveille() {
  const recharge = vi.fn<() => void>()
  vi.stubGlobal('location', { ...window.location, reload: recharge })
  vi.spyOn(Date, 'now').mockReturnValue(MAINTENANT)
  return recharge
}

function Formulaire({ modifie }: { modifie: boolean }) {
  useSaisieEnCours(modifie)
  return null
}

afterEach(() => {
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

describe('ErreurRoute, bouton « Réessayer »', () => {
  it('recharge la page quand un morceau de code n’a pas pu être chargé (la panne ne se répare pas autrement)', async () => {
    const recharge = rechargementSurveille()
    sessionStorage.setItem(DERNIER_RECHARGEMENT, String(MAINTENANT))
    const user = userEvent.setup()
    const { invalide } = monteAvecErreur(
      new TypeError('Failed to fetch dynamically imported module: https://exemple.test/assets/entrer-abc.js'),
    )
    await user.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(recharge).toHaveBeenCalledOnce()
    expect(invalide).not.toHaveBeenCalled()
  })

  it('rejoue le chargement de la route (invalidate) pour toute autre erreur', async () => {
    const recharge = vi.fn<() => void>()
    vi.stubGlobal('location', { ...window.location, reload: recharge })
    const user = userEvent.setup()
    const { invalide } = monteAvecErreur(new Error('x is undefined'))
    await user.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(invalide).toHaveBeenCalled()
    expect(recharge).not.toHaveBeenCalled()
  })

  it('journalise une seule ligne, sans rien de l’erreur reçue : la référence seulement (ici, aucune)', async () => {
    const trace = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    monteAvecErreur(new Error('secret-journal'))
    await screen.findByRole('button', { name: 'Réessayer' })
    const lignes = trace.mock.calls.filter(([premier]) => premier === 'erreur de route :')
    expect(lignes).toEqual([['erreur de route :', 'sans référence']])
  })
})

describe('ErreurRoute, page ouverte pendant un déploiement', () => {
  it('se recharge seule une fois quand un morceau de code a disparu, et le note pour la session', async () => {
    const recharge = rechargementSurveille()
    monteAvecErreur(new TypeError(ECHEC_DE_CHARGEMENT))
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(recharge).toHaveBeenCalledOnce()
    expect(sessionStorage.getItem(DERNIER_RECHARGEMENT)).toBe(String(MAINTENANT))
  })

  it('ne se recharge jamais en boucle : si le morceau manque encore juste après, l’écran reste et attend « Réessayer »', async () => {
    const recharge = rechargementSurveille()
    sessionStorage.setItem(DERNIER_RECHARGEMENT, String(MAINTENANT - 4 * 60_000))
    monteAvecErreur(new TypeError(ECHEC_DE_CHARGEMENT))
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(recharge).not.toHaveBeenCalled()
  })

  it('se recharge de nouveau pour un déploiement plus tardif, dans le même onglet', async () => {
    const recharge = rechargementSurveille()
    sessionStorage.setItem(DERNIER_RECHARGEMENT, String(MAINTENANT - 6 * 60_000))
    monteAvecErreur(new TypeError(ECHEC_DE_CHARGEMENT))
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(recharge).toHaveBeenCalledOnce()
  })

  it('attend la fin d’une saisie en cours avant de recharger', async () => {
    const recharge = rechargementSurveille()
    const formulaire = render(<Formulaire modifie />)
    monteAvecErreur(new TypeError(ECHEC_DE_CHARGEMENT))
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(recharge).not.toHaveBeenCalled()

    formulaire.rerender(<Formulaire modifie={false} />)
    await vi.waitFor(() => expect(recharge).toHaveBeenCalledOnce())
  })

  it('ne recharge jamais seule pour une autre erreur', async () => {
    const recharge = rechargementSurveille()
    monteAvecErreur(new Error('x is undefined'))
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(recharge).not.toHaveBeenCalled()
  })

  it('ne recharge pas seule quand la session du navigateur est inaccessible (rien n’empêcherait une boucle)', async () => {
    const recharge = rechargementSurveille()
    const refuse = () => {
      throw new DOMException('refusé', 'SecurityError')
    }
    vi.stubGlobal('sessionStorage', { getItem: refuse, setItem: refuse })
    monteAvecErreur(new TypeError(ECHEC_DE_CHARGEMENT))
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(recharge).not.toHaveBeenCalled()
  })
})

describe('ErreurRoute, morceau de code touché hors ligne (première visite, sans service worker)', () => {
  it('ne recharge pas seule hors ligne : la page reste, et se recharge au retour du réseau', async () => {
    const recharge = rechargementSurveille()
    onlineManager.setOnline(false)
    monteAvecErreur(new TypeError(ECHEC_DE_CHARGEMENT))
    await screen.findByRole('button', { name: 'Réessayer' })
    expect(recharge).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(DERNIER_RECHARGEMENT), 'la tentative n’est pas comptée').toBeNull()

    act(() => onlineManager.setOnline(true))
    await vi.waitFor(() => expect(recharge).toHaveBeenCalledOnce())
  })

  it('« Réessayer » hors ligne ne recharge pas tout de suite ; il recharge au retour du réseau, même juste après un rechargement seul', async () => {
    const recharge = rechargementSurveille()
    sessionStorage.setItem(DERNIER_RECHARGEMENT, String(MAINTENANT))
    onlineManager.setOnline(false)
    const user = userEvent.setup()
    monteAvecErreur(new TypeError(ECHEC_DE_CHARGEMENT))
    await user.click(await screen.findByRole('button', { name: 'Réessayer' }))
    expect(recharge).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()

    act(() => onlineManager.setOnline(true))
    await vi.waitFor(() => expect(recharge).toHaveBeenCalledOnce())
  })
})
