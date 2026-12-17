import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { compte as textes } from '../textes/compte'
import { entrer } from '../textes/entrer'
import { erreurs } from '../textes/erreurs'
import { verifieAxe } from '../test/axe'
import { navigateurAvecCles, navigateurRefuse, OPTIONS_DE_CONNEXION, PREUVE_ENVOYEE } from '../test/navigateur-cles'
import { MotionProvider } from '../ui/MotionProvider'
import { PreuveRecente } from './PreuveRecente'

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  serveur.resetHandlers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
})
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const DEMANDE = { code_request_id: '8f0f3a52-5b0e-4a63-9a5c-0d4b9f0f6c11', expires_in_s: 600, resend_after_s: 60, message: 'x' }
const refuse = (statut: number, code: string, entetes: Record<string, string> = {}) =>
  HttpResponse.json({ title: 'x', code }, { status: statut, headers: { ...PROBLEME, ...entetes } })

/** L'API de la preuve, qui garde ce qu'on lui envoie ; chaque essai remplace la route qu'il fait échouer. */
function apiDeLaPreuve() {
  const vu = { defis: [] as unknown[], codes: 0, preuves: [] as unknown[] }
  serveur.use(
    http.post(`${API}/me/passkey-challenges`, async ({ request }) => (vu.defis.push(await request.json()), HttpResponse.json({ options: OPTIONS_DE_CONNEXION }))),
    http.post(`${API}/me/reauthentication-codes`, () => ((vu.codes += 1), HttpResponse.json(DEMANDE, { status: 202 }))),
    http.post(`${API}/me/reauthentication`, async ({ request }) => (vu.preuves.push(await request.json()), new HttpResponse(null, { status: 204 }))),
  )
  return vu
}

function monte(email: string | null = 'sam@exemple.fr') {
  const surPreuve = vi.fn<() => void>()
  const rendu = render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <MotionProvider>
          <PreuveRecente email={email} surPreuve={surPreuve} />
        </MotionProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  return { surPreuve, ...rendu }
}

const bouton = () => screen.getByRole('button', { name: textes.prouveQueCEstToi })
const feuille = () => screen.findByRole('dialog', { name: textes.unCodePartVers('sam@exemple.fr') })
const cases = () => screen.getByRole('textbox', { name: entrer.codeLibelle })
const prouvee = () => screen.findByRole('button', { name: textes.cEstBienToi })

describe('« Prouve que c’est toi » : l’empreinte d’abord', () => {
  it('le défi de réauthentification, l’empreinte, puis la preuve : le bouton devient « C’est bien toi », annoncé', async () => {
    const vu = apiDeLaPreuve()
    const { get } = navigateurAvecCles()
    const user = userEvent.setup()
    const { surPreuve, container } = monte()
    await user.click(bouton())

    await prouvee()
    expect(vu.defis).toEqual([{ purpose: 'reauthentication' }])
    expect(get).toHaveBeenCalledOnce()
    expect(vu.preuves).toEqual([{ method: 'passkey', credential: PREUVE_ENVOYEE }])
    expect(vu.codes).toBe(0)
    expect(surPreuve).toHaveBeenCalledOnce()
    expect(screen.getByRole('status')).toHaveTextContent(textes.cEstBienToi)
    await verifieAxe(container)
  })

  it('prouvée, elle ne se refait pas : un nouvel appui ne demande rien', async () => {
    const vu = apiDeLaPreuve()
    navigateurAvecCles()
    const user = userEvent.setup()
    const { surPreuve } = monte()
    await user.click(bouton())
    await user.click(await prouvee())
    expect(vu.defis).toHaveLength(1)
    expect(surPreuve).toHaveBeenCalledOnce()
  })

  it('deux appuis du même instant : un seul défi', async () => {
    const vu = apiDeLaPreuve()
    navigateurAvecCles()
    monte()
    act(() => {
      bouton().click()
      bouton().click()
    })
    await prouvee()
    expect(vu.defis).toHaveLength(1)
  })

  it.each([
    ['la personne n’a aucune clé (409 aucune_cle)', () => serveur.use(http.post(`${API}/me/passkey-challenges`, () => refuse(409, 'aucune_cle')))],
    ['la page n’admet pas les clés (403 cle_origine_non_admise)', () => serveur.use(http.post(`${API}/me/passkey-challenges`, () => refuse(403, 'cle_origine_non_admise')))],
    ['l’empreinte est annulée', (get: ReturnType<typeof navigateurAvecCles>['get']) => get.mockImplementation(() => navigateurRefuse('NotAllowedError'))],
    ['l’API refuse l’empreinte (403 preuve_incorrecte)', () => serveur.use(http.post(`${API}/me/reauthentication`, () => refuse(403, 'preuve_incorrecte')))],
  ])('%s : le code part, et la feuille « Un code part vers… » s’ouvre', async (_cas, echoue) => {
    const vu = apiDeLaPreuve()
    const { get } = navigateurAvecCles()
    echoue(get)
    const user = userEvent.setup()
    monte()
    await user.click(bouton())

    await feuille()
    expect(vu.codes).toBe(1)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('un navigateur sans clés d’accès : le code tout de suite, sans défi', async () => {
    const vu = apiDeLaPreuve()
    const user = userEvent.setup()
    monte()
    await user.click(bouton())
    await feuille()
    expect(vu.defis).toEqual([])
  })

  it('une panne du défi (503) : la phrase, et aucun mail ne part', async () => {
    const vu = apiDeLaPreuve()
    navigateurAvecCles()
    serveur.use(http.post(`${API}/me/passkey-challenges`, () => new HttpResponse(null, { status: 503 })))
    const user = userEvent.setup()
    monte()
    await user.click(bouton())
    expect(await screen.findByRole('alert')).toHaveTextContent(erreurs.serveur)
    expect(vu.codes).toBe(0)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bouton()).not.toHaveAttribute('aria-busy')
  })
})

describe('« Prouve que c’est toi » : le code par mail', () => {
  it('six chiffres : la preuve part avec la demande, la feuille se ferme, « C’est bien toi »', async () => {
    const vu = apiDeLaPreuve()
    const user = userEvent.setup()
    const { surPreuve } = monte()
    await user.click(bouton())
    await feuille()
    await user.type(cases(), '482913')

    await prouvee()
    expect(vu.preuves).toEqual([{ method: 'email_code', code_request_id: DEMANDE.code_request_id, code: '482913' }])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(surPreuve).toHaveBeenCalledOnce()
  })

  it('un code refusé (403 preuve_incorrecte) : « Ce code ne marche pas », la feuille reste ; le bon code passe ensuite', async () => {
    const vu = apiDeLaPreuve()
    let essais = 0
    serveur.use(http.post(`${API}/me/reauthentication`, () => ((essais += 1) === 1 ? refuse(403, 'preuve_incorrecte') : new HttpResponse(null, { status: 204 }))))
    const user = userEvent.setup()
    const { surPreuve } = monte()
    await user.click(bouton())
    await feuille()
    await user.type(cases(), '000000')

    expect(await screen.findByText(entrer.codeRefuse)).toBeInTheDocument()
    expect(surPreuve).not.toHaveBeenCalled()
    expect(cases()).toHaveValue('')
    await user.type(cases(), '482913')
    await prouvee()
    expect(vu.codes).toBe(1)
  })

  it('trop d’essais (429) : la pause dite sous les cases, qui ne se remplissent plus', async () => {
    apiDeLaPreuve()
    serveur.use(http.post(`${API}/me/reauthentication`, () => refuse(429, 'trop_de_demandes', { 'Retry-After': '900' })))
    const user = userEvent.setup()
    monte()
    await user.click(bouton())
    await feuille()
    await user.type(cases(), '482913')
    expect(await screen.findByText(entrer.pause('15 minutes'))).toBeInTheDocument()
    expect(cases()).toHaveAttribute('readonly')
  })

  it('la pause finie, les cases se vident et reprennent le focus : un code tapé de nouveau repart', async () => {
    const vu = apiDeLaPreuve()
    let essais = 0
    serveur.use(
      http.post(`${API}/me/reauthentication`, () => {
        essais += 1
        return refuse(429, 'trop_de_demandes', { 'Retry-After': '1' })
      }),
    )
    const user = userEvent.setup()
    monte()
    await user.click(bouton())
    await feuille()
    await user.type(cases(), '482913')
    await screen.findByText(entrer.pause('1 seconde'))
    await waitFor(() => expect(cases()).not.toHaveAttribute('readonly'), { timeout: 3000 })
    expect(cases()).toHaveValue('')
    expect(cases()).toHaveFocus()
    await user.type(cases(), '135790')
    await waitFor(() => expect(essais).toBe(2))
    expect(vu.codes).toBe(1)
  })

  it('trop de codes demandés (429) : la pause est dite près du bouton, aucune feuille ne s’ouvre', async () => {
    apiDeLaPreuve()
    serveur.use(http.post(`${API}/me/reauthentication-codes`, () => refuse(429, 'trop_de_demandes', { 'Retry-After': '900' })))
    const user = userEvent.setup()
    monte()
    await user.click(bouton())
    expect(await screen.findByRole('alert')).toHaveTextContent(entrer.tropDeDemandes('15 minutes'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('« Recevoir un nouveau code » : une nouvelle demande, dont l’identifiant part avec le code', async () => {
    const vu = apiDeLaPreuve()
    serveur.use(
      http.post(`${API}/me/reauthentication-codes`, () => {
        vu.codes += 1
        return HttpResponse.json({ ...DEMANDE, code_request_id: `0000000${vu.codes}-0000-4000-8000-000000000000`, resend_after_s: 0 }, { status: 202 })
      }),
    )
    const user = userEvent.setup()
    monte()
    await user.click(bouton())
    await feuille()
    await user.click(screen.getByRole('button', { name: entrer.nouveauCode }))
    await waitFor(() => expect(vu.codes).toBe(2))
    await user.type(cases(), '482913')
    await prouvee()
    expect(vu.preuves).toEqual([{ method: 'email_code', code_request_id: '00000002-0000-4000-8000-000000000000', code: '482913' }])
  })

  it('la feuille fermée par la personne : rien n’est prouvé, le bouton reprend', async () => {
    const vu = apiDeLaPreuve()
    const user = userEvent.setup()
    const { surPreuve } = monte()
    await user.click(bouton())
    fireEvent(await feuille(), new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(surPreuve).not.toHaveBeenCalled()
    await user.click(bouton())
    await feuille()
    expect(vu.codes).toBe(2)
  })

  it('un compte sans adresse : la feuille le dit sans adresse', async () => {
    apiDeLaPreuve()
    const user = userEvent.setup()
    monte(null)
    await user.click(bouton())
    expect(await screen.findByRole('dialog', { name: textes.unCodePartVers(textes.tonAdresse) })).toBeInTheDocument()
  })
})
