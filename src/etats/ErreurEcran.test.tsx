import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErreurApi, ErreurReseau } from '../api/erreurs'
import { verifieAxe } from '../test/axe'
import { erreurs } from '../textes/erreurs'
import { etats, problemes } from '../textes/etats'
import { ErreurEcran } from './ErreurEcran'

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
    expect(alerte).toHaveTextContent(problemes.get('erreur_interne')!)
    expect(alerte).toHaveTextContent(`${etats.reference} req_a1b2c3`)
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

  it('journalise UNE fois, avec la référence seulement : ni message, ni pile, ni détail (même en mode strict)', async () => {
    const trace = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    monte(piege)
    await screen.findByRole('alert')
    const nos = trace.mock.calls.filter(([premier]) => premier === 'erreur de route :')
    expect(nos).toEqual([['erreur de route :', 'req_a1b2c3']])
    expect(JSON.stringify(trace.mock.calls)).not.toMatch(/NullPointer|Internal|Service\.java/)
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
