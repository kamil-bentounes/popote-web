import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { checkForNewVersion } from '../pwa/new-version'
import { verifieAxe } from '../test/axe'
import { etats } from '../textes/etats'
import { NonTrouvee } from './NonTrouvee'

vi.mock('../pwa/new-version', () => ({ checkForNewVersion: vi.fn<() => Promise<void>>(() => Promise.resolve()) }))

function monte() {
  const racine = createRootRoute()
  const page = createRoute({ getParentRoute: () => racine, path: '/', component: NonTrouvee })
  const routeur = createRouter({ routeTree: racine.addChildren([page]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  return render(<StrictMode><RouterProvider router={routeur} /></StrictMode>)
}

describe('NonTrouvee', () => {
  it('cherche une nouvelle version de l’appli : une page ouverte avant un déploiement ne connaît pas encore les pages qu’il ajoute', async () => {
    vi.mocked(checkForNewVersion).mockClear()
    monte()
    await screen.findByRole('heading', { level: 1 })
    expect(checkForNewVersion).toHaveBeenCalled()
  })

  it('a un titre de niveau 1, une phrase du catalogue et un lien vers « / »', async () => {
    monte()
    expect(await screen.findByRole('heading', { level: 1, name: etats.introuvableTitre })).toBeInTheDocument()
    expect(screen.getByText(etats.introuvableAide)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: etats.retourAccueil })).toHaveAttribute('href', '/')
  })

  it('n’est pas une alerte : une adresse inconnue n’interrompt pas la lecture, c’est une page', async () => {
    monte()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('a la marmite décorative, et pas de bouton « Réessayer » : recommencer ne trouverait rien de plus', async () => {
    const { container } = monte()
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelector('.marmite')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('n’a aucune violation axe', async () => {
    const { container } = monte()
    await screen.findByRole('heading', { level: 1 })
    expect(await verifieAxe(container)).toEqual([])
  })
})
