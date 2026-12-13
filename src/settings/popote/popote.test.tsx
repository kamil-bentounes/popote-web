import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { creeRouteur } from '../../router'
import { composants } from '../../textes/composants'
import { etats } from '../../textes/etats'
import { navigation } from '../../textes/navigation'
import { settings } from '../../textes/settings'
import { verifieAxe } from '../../test/axe'
import { MotionProvider } from '../../ui/MotionProvider'

const textes = settings.popote

// Le routeur réel, l'arbre de routes réel et le client réel : seuls le réseau et la voix de l'appareil sont simulés.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const API = 'http://localhost:3000/api/v1'
const PROBLEME = { 'Content-Type': 'application/problem+json' }
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Sam et Léa' } }
const preferences = (speakReplies: boolean) => ({ person: { speak_replies: speakReplies }, device: { hands_free: false } })
const ecrite = (enabled: boolean) => ({ key: 'speak_replies', enabled, patch: { cards: {}, server_now: '2026-11-20T18:00:00Z' } })

/** Une voix d'appareil simulée (`speechSynthesis`, `SpeechSynthesisUtterance`) ; `dites` garde ce qu'elle a dit. */
function voixDeLAppareil() {
  const dites: { text: string; lang: string; voice: unknown }[] = []
  const francaise = { lang: 'fr-FR', name: 'Amélie' }
  class Phrase {
    lang = ''
    voice: unknown = null
    readonly text: string
    constructor(text: string) {
      this.text = text
    }
  }
  vi.stubGlobal('SpeechSynthesisUtterance', Phrase)
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [{ lang: 'en-US', name: 'Samantha' }, francaise],
    cancel: () => undefined,
    speak: (phrase: Phrase) => dites.push({ text: phrase.text, lang: phrase.lang, voice: phrase.voice }),
  })
  return { dites, francaise }
}
beforeEach(() => vi.unstubAllGlobals())

/** L'API des préférences ; `envois` garde chaque écriture notée par `note`, `lectures` compte les lectures. */
function api({ moi = SAM as object, lues = preferences(false) as object } = {}) {
  const envois: { url: string; body: unknown; key: string | null }[] = []
  const lectures = { preferences: 0 }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(moi)),
    // La carte « Aide et bugs » lit « Mes signalements » : son point vert.
    http.get(`${API}/me/bug-reports`, () => HttpResponse.json({ items: [], next_cursor: null })),
    http.get(`${API}/me/preferences`, () => {
      lectures.preferences += 1
      return HttpResponse.json(lues)
    }),
  )
  const note = async (request: Request) => {
    envois.push({ url: new URL(request.url).pathname, body: await request.json(), key: request.headers.get('Idempotency-Key') })
  }
  return { envois, lectures, note }
}

function monte() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/reglages/popote'] }) })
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

const titre = () => screen.findByRole('heading', { name: settings.cards.popote, level: 1 })
const voix = () => screen.getByRole('region', { name: textes.voice.title })
const parle = () => within(voix()).getByRole('switch', { name: textes.voice.speaks })
const ecouter = () => within(voix()).queryByRole('button', { name: textes.voice.listen })

describe('/reglages/popote : sa voix', () => {
  it('montre « Popote parle » comme l’API le rend et « Écouter » ; pas « Mains libres », masqué tant que l’essai n’a pas réussi', async () => {
    voixDeLAppareil()
    api({ lues: preferences(true) })
    const { container } = monte()
    await titre()
    await waitFor(() => expect(document.title).toBe(navigation.titrePopote))

    expect(parle()).toHaveAttribute('aria-checked', 'true')
    expect(parle()).toBeEnabled()
    expect(ecouter()).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: /mains libres/i })).toBeNull()
    await verifieAxe(container)
  })

  it('« Écouter » dit « Bonjour Sam ! » en français, avec une voix française de l’appareil', async () => {
    const { dites, francaise } = voixDeLAppareil()
    api()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(ecouter()!)
    expect(dites).toEqual([{ text: 'Bonjour Sam !', lang: 'fr-FR', voice: francaise }])
  })

  it('sans prénom, « Écouter » dit « Bonjour ! »', async () => {
    const { dites } = voixDeLAppareil()
    api({ moi: { ...SAM, display_name: null } })
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(ecouter()!)
    expect(dites.map((dite) => dite.text)).toEqual(['Bonjour !'])
  })

  it('sans voix sur l’appareil, la ligne est grisée : « Pas disponible sur cet appareil. », sans « Écouter » (45)', async () => {
    api({ lues: preferences(true) })
    const { container } = monte()
    await titre()
    expect(parle()).toBeDisabled()
    expect(parle()).toHaveAccessibleDescription(textes.voice.unavailable)
    expect(ecouter()).toBeNull()
    await verifieAxe(container)
  })

  it('« Popote parle » ne bascule qu’à la réponse de l’API ; un second appui n’écrit rien', async () => {
    voixDeLAppareil()
    const { envois, note } = api()
    let repond: () => void = () => undefined
    serveur.use(
      http.put(`${API}/me/preferences/:key`, async ({ request }) => {
        await note(request)
        await new Promise<void>((resolve) => (repond = resolve))
        return HttpResponse.json(ecrite(true))
      }),
    )
    monte()
    await titre()

    // Deux appuis dans le même instant : l'état de l'écriture n'est vu qu'au rendu suivant.
    fireEvent.click(parle())
    fireEvent.click(parle())
    await waitFor(() => expect(envois).toHaveLength(1))
    expect(envois[0]).toMatchObject({ url: '/api/v1/me/preferences/speak_replies', body: { enabled: true } })
    expect(envois[0]?.key).toMatch(/^".+"$/)
    expect(parle()).toHaveAttribute('aria-checked', 'false')
    expect(within(voix()).getByText(composants.enAttente)).toBeInTheDocument()

    repond()
    await waitFor(() => expect(parle()).toHaveAttribute('aria-checked', 'true'))
    expect(within(voix()).queryByText(composants.enAttente)).not.toBeInTheDocument()
    expect(envois).toHaveLength(1)
  })

  it('« Annuler » le laisse comme il était et relit les préférences (l’écriture a pu passer)', async () => {
    voixDeLAppareil()
    const { lectures } = api()
    serveur.use(
      http.put(`${API}/me/preferences/:key`, async () => {
        await delay('infinite')
        return HttpResponse.json(ecrite(true))
      }),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    const avant = lectures.preferences
    await user.click(parle())
    await user.click(within(voix()).getByRole('button', { name: composants.annuler }))

    expect(within(voix()).queryByText(composants.enAttente)).not.toBeInTheDocument()
    expect(parle()).toHaveAttribute('aria-checked', 'false')
    expect(parle()).toHaveFocus()
    await waitFor(() => expect(lectures.preferences).toBe(avant + 1))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('un refus de l’API est dit sous la voix, et l’interrupteur garde son état', async () => {
    voixDeLAppareil()
    api()
    serveur.use(
      http.put(`${API}/me/preferences/:key`, () =>
        HttpResponse.json(
          { type: 'https://notre-popote.fr/problemes/erreur_interne', title: 'Refus', status: 500, detail: '', instance: 'r1', code: 'erreur_interne' },
          { status: 500, headers: PROBLEME },
        ),
      ),
    )
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(parle())
    expect(await within(voix()).findByRole('alert')).not.toBeEmptyDOMElement()
    expect(parle()).toHaveAttribute('aria-checked', 'false')
  })

  it('les préférences illisibles : l’écran d’erreur de la route, jamais un interrupteur inventé', async () => {
    voixDeLAppareil()
    api()
    serveur.use(http.get(`${API}/me/preferences`, () => HttpResponse.json({ title: 'x' }, { status: 503, headers: PROBLEME })))
    monte()
    expect(await screen.findByRole('heading', { name: etats.erreurTitre })).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })
})
