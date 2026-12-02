import { MutationObserver, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { lit } from '../api/appel'
import { client } from '../api/client'
import { nouvelleCle } from '../api/idempotence'
import { creeQueryClient } from '../api/query-client'
import { optionsEcriture } from '../api/reprises'
import { verifieAxe } from '../test/axe'
import { reseau } from '../textes/reseau'
import { BandeauReseau, ContenuReseau } from './BandeauReseau'
import { demarreReseau } from './reseau'

const INVITEE = { first_name: 'Léa', email: 'lea@exemple.fr' }

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())
beforeEach(() => onlineManager.setOnline(true))
afterEach(() => onlineManager.setOnline(true))

const coupe = () => act(() => void window.dispatchEvent(new Event('offline')))
const revient = () => act(() => void window.dispatchEvent(new Event('online')))

describe('ContenuReseau', () => {
  it('en ligne : une région `status` présente mais vide, rien à voir', () => {
    const { container } = render(<ContenuReseau enLigne />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(container).not.toHaveTextContent(reseau.horsLigne)
  })

  it('hors ligne : la phrase est dans la région, dite après le montage', () => {
    render(<ContenuReseau enLigne={false} />)
    expect(screen.getByRole('status')).toHaveTextContent(reseau.horsLigne)
  })

  it('rend la région vide au rendu serveur, avant tout effet, même hors ligne', async () => {
    const { renderToString } = await import('react-dom/server')
    expect(renderToString(<ContenuReseau enLigne={false} />)).toMatch(/<output[^>]*><\/output>/)
  })

  it.each([true, false])('n’a qu’une région `status` et passe axe (en ligne : %s)', async (enLigne) => {
    const { container } = render(<ContenuReseau enLigne={enLigne} />)
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('BandeauReseau', () => {
  it('suit les événements `offline` et `online` du navigateur : annoncé, puis retiré', async () => {
    render(<StrictMode><BandeauReseau /></StrictMode>)
    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()
    coupe()
    expect(region).toHaveTextContent(reseau.horsLigne)
    revient()
    expect(region).toBeEmptyDOMElement()
  })

  it('la région reste le même nœud d’un état à l’autre (une région remontée ne s’annonce pas)', () => {
    render(<BandeauReseau />)
    const avant = screen.getByRole('status')
    coupe()
    expect(screen.getByRole('status')).toBe(avant)
  })

  it('démarré hors ligne (la PWA s’ouvre sans réseau), le dit tout de suite : `demarreReseau` lit `navigator.onLine`', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    demarreReseau()
    render(<BandeauReseau />)
    expect(screen.getByRole('status')).toHaveTextContent(reseau.horsLigne)
    expect(onlineManager.isOnline()).toBe(false)
    vi.restoreAllMocks()
  })
})

describe('hors ligne, les écritures attendent', () => {
  it('une écriture faite pendant la coupure part UNE fois au retour du réseau, avec la clé d’origine, sans rien perdre', async () => {
    const cles: (string | null)[] = []
    serveur.use(
      http.post('http://localhost:3000/api/v1/me/invitations', ({ request }) => {
        cles.push(request.headers.get('Idempotency-Key'))
        return HttpResponse.json({ id: 'i1' }, { status: 201 })
      }),
    )
    const queryClient: QueryClient = creeQueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <BandeauReseau />
      </QueryClientProvider>,
    )
    coupe()
    expect(screen.getByRole('status')).toHaveTextContent(reseau.horsLigne)
    const cle = nouvelleCle()
    const invite = new MutationObserver(
      queryClient,
      optionsEcriture((variables: { cle: string }) =>
        lit(client.POST('/api/v1/me/invitations', { params: { header: { 'Idempotency-Key': variables.cle } }, body: INVITEE })),
      ),
    )
    const envoi = invite.mutate({ cle })
    await new Promise((fin) => setTimeout(fin, 50))
    expect(cles).toEqual([])
    revient()
    await envoi
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(cles).toEqual([cle])
  })
})
