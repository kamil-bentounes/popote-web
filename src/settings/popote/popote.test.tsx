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
import { plain } from '../../test/plain'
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

const SAM_MEMBRE = { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 }
const LEA_MEMBRE = { id: 'p2', first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 }
const foyerDe = (...members: object[]) => ({ id: 'f1', name: 'Sam et Léa', custom_name: null, name_version: 0, seats: 2, members })

// La limite du foyer (`GET /assistant/limite`) : 6 h à Paris, c'est 5 h UTC en hiver.
const DEMAIN_6_H = '2026-11-21T05:00:00Z'
const LE_1ER_DECEMBRE = '2026-12-01T05:00:00Z'
const limite = (autres: object = {}) => ({
  available: true,
  mode: 'normal',
  cause: null,
  back_at: null,
  remaining_day_pct: 62,
  remaining_month_pct: 80,
  day_back_at: DEMAIN_6_H,
  month_back_at: LE_1ER_DECEMBRE,
  warn_below_pct: 20,
  ...autres,
})

/** L'API des préférences ; `envois` garde chaque écriture notée par `note`, `lectures` compte les lectures. */
function api({ moi = SAM as object, lues = preferences(false) as object, compteur = limite() as object, foyer = foyerDe(SAM_MEMBRE, LEA_MEMBRE) as object } = {}) {
  const envois: { url: string; body: unknown; key: string | null }[] = []
  const lectures = { preferences: 0, limite: 0 }
  serveur.use(
    http.get(`${API}/me`, () => HttpResponse.json(moi)),
    http.get(`${API}/household`, () => HttpResponse.json(foyer)),
    http.get(`${API}/assistant/limite`, () => {
      lectures.limite += 1
      return HttpResponse.json(compteur)
    }),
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

function monte(chemin = '/reglages/popote') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: [chemin] }) })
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
    expect(dites).toEqual([{ text: 'Bonjour Sam\u202f!', lang: 'fr-FR', voice: francaise }])
  })

  it('sans prénom, « Écouter » dit « Bonjour ! »', async () => {
    const { dites } = voixDeLAppareil()
    api({ moi: { ...SAM, display_name: null } })
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(ecouter()!)
    expect(dites.map((dite) => dite.text)).toEqual(['Bonjour\u202f!'])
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

const usage = textes.usage
const compteur = () => screen.findByRole('region', { name: usage.title })
const bulle = () => screen.getByTestId('bulle-popote')
const jauge = (nom: string) => screen.getByRole('progressbar', { name: nom })

describe('/reglages/popote : ce que tu m’as demandé (§ 9.1)', () => {
  it('montre le reste d’aujourd’hui et du mois tels que l’API les rend, leurs retours à Paris, et dit que l’usage est celui du foyer, à deux (14)', async () => {
    voixDeLAppareil()
    api()
    const { container } = monte()
    const region = within(await compteur())

    expect(bulle()).toHaveTextContent(usage.bubble)
    expect(region.getByText(plain(usage.remaining(62)))).toBeInTheDocument()
    expect(region.getByText('Ça repart à 6 h.')).toBeInTheDocument()
    expect(region.getByText(plain(usage.remaining(80)))).toBeInTheDocument()
    expect(region.getByText('Ça repart le 1er.')).toBeInTheDocument()
    expect(region.getByText(plain(usage.shared))).toBeInTheDocument()
    // La jauge se remplit de ce qui est pris : pleine, la limite est atteinte.
    expect(jauge(usage.used.day)).toHaveAttribute('aria-valuenow', '38')
    expect(jauge(usage.used.month)).toHaveAttribute('aria-valuenow', '20')
    expect(region.queryByText(usage.reached.day)).toBeNull()
    await verifieAxe(container)
  })

  it('n’écrit aucun chiffre qui ne vienne de l’API : ni plafond, ni nombre de demandes (14)', async () => {
    voixDeLAppareil()
    api({ compteur: limite({ remaining_day_pct: 37, remaining_month_pct: 91, day_back_at: '2026-11-21T05:30:00Z' }) })
    monte()
    const texte = (await compteur()).textContent ?? ''

    expect(texte).toContain(usage.remaining(37))
    expect(texte).toContain('Ça repart à 6\u00a0h\u00a030.')
    expect(new Set(texte.match(/\d+/g))).toEqual(new Set(['37', '6', '30', '91', '1']))
  })

  it('seul dans le foyer, le compteur est à toi seul', async () => {
    voixDeLAppareil()
    api({ foyer: foyerDe(SAM_MEMBRE) })
    monte()
    const region = within(await compteur())
    expect(region.getByText(usage.alone)).toBeInTheDocument()
    expect(region.queryByText(plain(usage.shared))).toBeNull()
  })

  it('sous le seuil de l’API, la jauge passe au jaune et le chiffre reste écrit ; au seuil, non', async () => {
    voixDeLAppareil()
    api({ compteur: limite({ remaining_day_pct: 19, remaining_month_pct: 20 }) })
    monte()
    const region = within(await compteur())
    expect(jauge(usage.used.day)).toHaveClass('jauge--jaune')
    expect(region.getByText(plain(usage.remaining(19)))).toBeInTheDocument()
    expect(jauge(usage.used.month)).not.toHaveClass('jauge--jaune')
  })

  it('limite du jour atteinte : la jauge du jour pleine au rose, « Je reviens à 6 h. », la marmite le dit, et le mois n’est pas plein (35)', async () => {
    voixDeLAppareil()
    api({ compteur: limite({ available: false, mode: 'rest', cause: 'day', back_at: DEMAIN_6_H, remaining_day_pct: 0, remaining_month_pct: 40 }) })
    const { container } = monte()
    const region = within(await compteur())

    expect(bulle()).toHaveTextContent(`${usage.resting.day} ${usage.resting.after} Je reviens à 6 h.`)
    expect(jauge(usage.used.day)).toHaveClass('jauge--rose')
    expect(jauge(usage.used.day)).toHaveAttribute('aria-valuenow', '100')
    expect(region.getByText(usage.reached.day)).toBeInTheDocument()
    expect(region.getByText('Je reviens à 6 h.')).toBeInTheDocument()
    expect(jauge(usage.used.month)).not.toHaveClass('jauge--rose')
    expect(region.getByText(plain(usage.remaining(40)))).toBeInTheDocument()
    // Tout se règle encore à l'écran.
    expect(parle()).toBeEnabled()
    await verifieAxe(container)
  })

  it('limite du mois atteinte : « J’ai atteint ma limite du mois. », et ça repart le 1er', async () => {
    voixDeLAppareil()
    api({ compteur: limite({ available: false, mode: 'rest', cause: 'month', back_at: LE_1ER_DECEMBRE, remaining_day_pct: 55, remaining_month_pct: 0 }) })
    monte()
    const region = within(await compteur())

    expect(bulle()).toHaveTextContent(`${usage.resting.month} ${usage.resting.after} Ça repart le 1er.`)
    expect(jauge(usage.used.month)).toHaveClass('jauge--rose')
    expect(region.getByText(usage.reached.month)).toBeInTheDocument()
  })

  it('en mode réduit, Popote répond encore : la jauge dit la limite atteinte, la marmite ne dit pas qu’elle s’arrête', async () => {
    voixDeLAppareil()
    api({ compteur: limite({ mode: 'reduced', cause: 'day', back_at: DEMAIN_6_H, remaining_day_pct: 0 }) })
    monte()
    const region = within(await compteur())
    expect(region.getByText(usage.reached.day)).toBeInTheDocument()
    expect(bulle()).toHaveTextContent(usage.bubble)
  })

  it('au repos pour une autre cause, la marmite dit qu’elle ne répond pas, sans heure inventée', async () => {
    voixDeLAppareil()
    api({ compteur: limite({ available: false, mode: 'rest', cause: 'outage', back_at: null }) })
    monte()
    await compteur()
    expect(bulle()).toHaveTextContent(`${usage.resting.other} ${usage.resting.after}`)
    expect(bulle().textContent).not.toMatch(/\d/)
  })

  it('au repos sans cause connue, Popote qui n’a peut-être jamais répondu ne dit pas qu’elle ne répond « plus »', async () => {
    voixDeLAppareil()
    api({ compteur: limite({ available: false, mode: 'rest', cause: null, back_at: null }) })
    monte()
    await compteur()
    expect(bulle()).toHaveTextContent('Je ne peux pas répondre pour l’instant. Les réglages restent à l’écran.')
  })

  it('un reste que l’API ne compte pas n’est pas montré ; s’il n’y en a aucun, l’écran le dit', async () => {
    voixDeLAppareil()
    api({ compteur: limite({ remaining_day_pct: null, day_back_at: null }) })
    const { unmount } = monte()
    await compteur()
    expect(screen.queryByRole('progressbar', { name: usage.used.day })).toBeNull()
    expect(jauge(usage.used.month)).toBeInTheDocument()
    unmount()

    api({ compteur: limite({ remaining_day_pct: null, remaining_month_pct: null }) })
    monte()
    expect(await within(await compteur()).findByText(usage.uncounted)).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('le compteur illisible : l’écran le dit, la voix reste réglable, et « Réessayer » le relit', async () => {
    voixDeLAppareil()
    const { lectures } = api()
    let illisible = true
    serveur.use(
      http.get(`${API}/assistant/limite`, () => (illisible ? HttpResponse.json({ title: 'x' }, { status: 503, headers: PROBLEME }) : undefined)),
    )
    const user = userEvent.setup()
    monte()
    const region = within(await compteur())

    expect(await region.findByText(usage.readFailed)).toBeInTheDocument()
    expect(parle()).toBeEnabled()
    illisible = false
    await user.click(region.getByRole('button', { name: etats.reessayer }))
    expect(await region.findByText(plain(usage.remaining(62)))).toBeInTheDocument()
    expect(lectures.limite).toBe(1)
  })
})

// Ce que rend `GET /me/popote-knows` (popote-api #1008) : les listes de `ia/charge.py`, et les services de sa configuration des modèles.
const GOOGLE = {
  name: 'Google, service payant',
  location: 'n’importe quel pays',
  kept: 'peut garder transitoirement ou en cache',
  may_train: false,
  human_review: false,
  used_for: ['repondre'],
}
const GROQ = { name: 'Groq', location: 'États-Unis', kept: '30 jours', may_train: true, human_review: true, used_for: ['dicter'] }
const LU = ['first_name', 'my_goals', 'my_meals', 'other_member_day', 'week', 'fridge', 'shopping', 'recipes', 'facts', 'allergies']
const PART = ['my_goals', 'my_meals', 'other_member_day', 'week', 'fridge', 'shopping', 'recipes', 'facts', 'photos', 'voice']
const JAMAIS = ['first_name', 'email_address', 'household_name', 'weight']
const savoirDe = (autres: object = {}) => ({
  read_in_app: LU,
  sent_to_provider: { data: PART, free_text: true, never: JAMAIS },
  services: [GOOGLE, GROQ],
  ...autres,
})

/** Ce que Popote sait ; `lectures` compte les lectures. */
function savoirRendu(rendu: object = savoirDe()) {
  const lectures = { savoir: 0 }
  serveur.use(
    http.get(`${API}/me/popote-knows`, () => {
      lectures.savoir += 1
      return HttpResponse.json(rendu)
    }),
  )
  return lectures
}

const savoir = () => screen.findByRole('heading', { name: textes.knowledge.title, level: 1 })
const lignes = (liste: string) => within(screen.getByRole('region', { name: liste })).getAllByRole('listitem')
const ditsDe = (codes: readonly string[]) => codes.map((code) => textes.knowledge.categories[code as keyof typeof textes.knowledge.categories])

describe('/reglages/popote/savoir : ce que je sais de toi (§ 9.3)', () => {
  it('« Voir », sous « Ce que je sais de toi » de « Popote et moi », ouvre la page', async () => {
    voixDeLAppareil()
    api()
    savoirRendu()
    const user = userEvent.setup()
    monte()
    await titre()
    await user.click(within(screen.getByRole('region', { name: textes.knowledge.title })).getByRole('link', { name: textes.knowledge.see }))

    expect(await savoir()).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe(navigation.titreSavoir))
  })

  it('ce que Popote lit, ce qui part et ce qui ne part jamais, chacun dans sa liste, tels que l’API les rend ; le texte libre part (40)', async () => {
    api()
    savoirRendu()
    const { container } = monte('/reglages/popote/savoir')
    await savoir()

    expect((await screen.findAllByRole('listitem')).length).toBeGreaterThan(0)
    expect(lignes(textes.knowledge.read.title).map((ligne) => ligne.textContent)).toEqual(ditsDe(LU))
    expect(lignes(textes.knowledge.sent.title).map((ligne) => ligne.textContent)).toEqual([textes.knowledge.sent.freeText, ...ditsDe(PART)])
    expect(lignes(textes.knowledge.never.title).map((ligne) => ligne.textContent)).toEqual(ditsDe(JAMAIS))
    expect(container).not.toHaveTextContent(/Sam|Léa|exemple\.fr/)
    await verifieAxe(container)
  })

  it('un code que l’écran ne sait pas encore dire est laissé de côté, le reste de sa liste montré', async () => {
    api()
    savoirRendu(savoirDe({ read_in_app: ['first_name', 'code_a_venir', 'fridge'] }))
    monte('/reglages/popote/savoir')
    await savoir()

    await screen.findByRole('region', { name: textes.knowledge.read.title })
    expect(lignes(textes.knowledge.read.title).map((ligne) => ligne.textContent)).toEqual(ditsDe(['first_name', 'fridge']))
  })

  it('les services extérieurs tels que l’API les rend : leur nom, où ils tournent, ce qu’ils gardent ; l’entraînement et la relecture là où ils sont vrais', async () => {
    api()
    savoirRendu()
    monte('/reglages/popote/savoir')
    await savoir()

    await screen.findByRole('region', { name: textes.knowledge.services.title(2) })
    const [google, groq] = lignes(textes.knowledge.services.title(2))
    expect(google).toHaveTextContent(plain(`${GOOGLE.name}${textes.knowledge.services.where('n’importe quel pays')}${textes.knowledge.services.kept(GOOGLE.kept)}`))
    expect(groq).toHaveTextContent(
      plain(`Groq${textes.knowledge.services.where('États-Unis')}${textes.knowledge.services.kept('30 jours')}${textes.knowledge.services.trains}${textes.knowledge.services.humanReview}`),
    )
    expect(screen.getByText(plain(textes.knowledge.voice))).toBeInTheDocument()
  })

  it('un seul service : « Ce service est extérieur à Popote. »', async () => {
    api()
    savoirRendu(savoirDe({ services: [GROQ] }))
    monte('/reglages/popote/savoir')
    await savoir()
    expect(await screen.findByRole('region', { name: 'Ce service est extérieur à Popote.' })).toBeInTheDocument()
  })

  it('mène à « Ce que j’ai retenu » et à « Mes données » ; son retour, à « Popote et moi »', async () => {
    voixDeLAppareil()
    api()
    savoirRendu()
    const user = userEvent.setup()
    monte('/reglages/popote/savoir')
    // Sur un grand écran, « Mes données » est aussi dans la colonne des sujets : les liens cherchés sont ceux de la page.
    const page = within((await savoir()).parentElement!)
    expect(page.getByRole('link', { name: textes.knowledge.remembered })).toHaveAttribute('href', '/reglages/cuisine/retenu')
    expect(page.getByRole('link', { name: textes.knowledge.data })).toHaveAttribute('href', '/reglages/donnees')

    await user.click(screen.getByRole('link', { name: textes.knowledge.back }))
    expect(await titre()).toBeInTheDocument()
  })

  it('illisible : la page le dit sans liste vide, ses liens restent, et « Réessayer » la relit', async () => {
    api()
    const lectures = savoirRendu()
    serveur.use(http.get(`${API}/me/popote-knows`, () => HttpResponse.json({ title: 'x' }, { status: 503, headers: PROBLEME }), { once: true }))
    const user = userEvent.setup()
    monte('/reglages/popote/savoir')
    const page = within((await savoir()).parentElement!)

    expect(await page.findByText(textes.knowledge.readFailed)).toBeInTheDocument()
    expect(page.queryByRole('listitem')).not.toBeInTheDocument()
    expect(page.getByRole('link', { name: textes.knowledge.data })).toBeInTheDocument()
    await user.click(page.getByRole('button', { name: etats.reessayer }))
    expect(await screen.findByRole('region', { name: textes.knowledge.services.title(2) })).toBeInTheDocument()
    expect(lignes(textes.knowledge.read.title)).toHaveLength(LU.length)
    expect(lectures.savoir).toBe(1)
  })
})
