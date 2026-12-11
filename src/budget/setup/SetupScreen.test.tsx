import { onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { StrictMode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Setup } from '../../api/ressources/budget-setup'
import { creeQueryClient } from '../../api/query-client'
import { creeRouteur } from '../../router'
import { verifieAxe } from '../../test/axe'
import { euros, LEA_SEAT, partnerSeat, SAM_SEAT, seat, setupDraft } from '../../test/budget'
import { MotionProvider } from '../../ui/MotionProvider'

// « Poser le budget » sur le VRAI arbre de routes, le vrai client et les vrais réglages des écritures : seul le réseau est simulé,
// par un faux brouillon qui tient sa version comme l'API (`If-Match`, `409 plan_perime` avec le brouillon à jour).
const API = 'http://localhost:3000/api/v1'
const SAM = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

type Sent = { method: string; path: string; ifMatch: string | null; key: string | null; body: unknown }

const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => {
  serveur.resetHandlers()
  onlineManager.setOnline(true)
  localStorage.clear()
  sessionStorage.clear()
})
afterAll(() => serveur.close())

/** Le brouillon du foyer côté API : il garde ce qu'on lui écrit, refuse une version périmée et note chaque écriture reçue. */
function fakeDraft(initial: Setup = setupDraft()) {
  const api = { draft: structuredClone(initial), sent: [] as Sent[] }
  const note = async (request: Request) => {
    const url = new URL(request.url)
    api.sent.push({ method: request.method, path: url.pathname.replace('/api/v1', ''), ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key'), body: await request.clone().json() })
  }
  const stale = () => HttpResponse.json({ type: 'https://notre-popote.fr/problemes/plan_perime', title: 'Plan périmé', status: 409, detail: 'Le brouillon a changé.', instance: 'r1', code: 'plan_perime', draft: api.draft }, { status: 409, headers: { 'Content-Type': 'application/problem+json' } })
  serveur.use(
    http.get(`${API}/budget/setup`, () => HttpResponse.json(api.draft)),
    http.put(`${API}/budget/seats/:seatId/income`, async ({ request, params }) => {
      await note(request)
      if (request.headers.get('If-Match') !== `"v${api.draft.plan_version}"`) return stale()
      const { amount } = (await request.json()) as { amount: { amount_cents: number } }
      const plan_version = api.draft.plan_version + 1
      api.draft = { ...api.draft, plan_version, places: api.draft.places.map((place) => (place.id === params.seatId ? { ...place, income: euros(amount.amount_cents) } : place)) }
      return HttpResponse.json({ seat_id: params.seatId, income: euros(amount.amount_cents), plan_version, proposal_id: null, auto_accepted: false })
    }),
    http.patch(`${API}/budget/plan`, async ({ request }) => {
      await note(request)
      if (request.headers.get('If-Match') !== `"v${api.draft.plan_version}"`) return stale()
      const { step, theme } = (await request.json()) as Pick<Setup, 'step' | 'theme'>
      api.draft = { ...api.draft, plan_version: api.draft.plan_version + 1, step, theme }
      return HttpResponse.json({ plan_version: api.draft.plan_version, step, theme })
    }),
    http.post(`${API}/budget/seats`, async ({ request }) => {
      await note(request)
      const { id, display_name } = (await request.json()) as { id: string; display_name: string }
      api.draft = { ...api.draft, places: [...api.draft.places, { id, slot: 2, display_name, is_me: false, linked: false, income: null, income_confirmed: false, share_accepted: false }] }
      return HttpResponse.json({ id, slot: 2, display_name, linked: false }, { status: 201 })
    }),
  )
  return api
}

function mount() {
  // Les réglages de l'appli, sans les attentes entre deux reprises : un test n'attend pas trois secondes.
  const queryClient = creeQueryClient()
  const defaults = queryClient.getDefaultOptions()
  queryClient.setDefaultOptions({ queries: { ...defaults.queries, retry: false }, mutations: { ...defaults.mutations, retryDelay: 0 } })
  const routeur = creeRouteur({ queryClient, history: createMemoryHistory({ initialEntries: ['/budget/poser'] }) })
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

const plain = (text: string | null) => (text ?? '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const bubbleText = () => plain(screen.getAllByRole('status').find((region) => region.classList.contains('bulle'))?.textContent ?? null)
const income = (name: string) => screen.getByRole('textbox', { name: `${name} gagne` })
const lines = (owner: HTMLElement) => within(owner).getAllByRole('status').map((line) => plain(line.textContent))
// La petite ligne sous le champ d'une personne ; sans nom, la dernière de la section, sous le bloc (l'avancée, l'attente du réseau).
const writeLine = (name?: string) =>
  (name === undefined ? lines(screen.getByRole('region', { name: 'Les revenus' })).at(-1) : lines(income(name).closest('li') as HTMLElement)[0]) ?? null
const quiet = () => lines(screen.getByRole('region', { name: 'Les revenus' })).join('')
const stepNamed = (name: string) => within(screen.getByRole('list', { name: 'Les étapes' })).getByText(name).closest('li') as HTMLElement

async function opens(draft?: Setup) {
  const api = fakeDraft(draft)
  const user = userEvent.setup()
  const rendu = mount()
  await screen.findByRole('textbox', { name: 'Sam gagne' })
  return { api, user, ...rendu }
}

describe('« Poser le budget » : les étapes et les revenus', () => {
  it('ouvre sur les revenus : quatre étapes, « Revenus » en cours, et Popote demande les revenus nets', async () => {
    await opens()
    expect(screen.getByRole('heading', { level: 1, name: 'Poser le budget' })).toBeTruthy()
    expect(document.title).toBe('Poser le budget · Popote')
    const steps = within(screen.getByRole('list', { name: 'Les étapes' })).getAllByRole('listitem')
    expect(steps.map((step) => plain(step.textContent))).toEqual(['Revenus, en cours', 'Charges', 'Partage', 'Banque'])
    expect(stepNamed('Revenus').getAttribute('aria-current')).toBe('step')
    expect(bubbleText()).toBe('On pose le budget ? Dis-moi vos revenus nets, à tous les deux.')
    expect((income('Sam') as HTMLInputElement).value).toBe('')
    expect((income('Léa') as HTMLInputElement).placeholder).toBe('?')
    expect(quiet()).toBe('')
  })

  it('note les deux revenus, chacun sur la version lue, puis passe aux charges', async () => {
    const { api, user } = await opens()
    await user.type(income('Sam'), '2 600')
    await user.tab()
    await waitFor(() => expect(plain((income('Sam') as HTMLInputElement).value)).toBe('2 600 €'))
    await user.type(income('Léa'), '1400,50{Enter}')
    await waitFor(() => expect(stepNamed('Charges').getAttribute('aria-current')).toBe('step'))
    expect(api.sent).toEqual([
      { method: 'PUT', path: `/budget/seats/${SAM_SEAT}/income`, ifMatch: '"v3"', key: null, body: { amount: euros(260_000) } },
      { method: 'PUT', path: `/budget/seats/${LEA_SEAT}/income`, ifMatch: '"v4"', key: null, body: { amount: euros(140_050) } },
      { method: 'PATCH', path: '/budget/plan', ifMatch: '"v5"', key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { step: 'charges', theme: 1 } },
    ])
    expect(bubbleText()).toBe('Noté ! Les charges, maintenant : un thème à la fois.')
    expect(plain(stepNamed('Revenus').textContent)).toBe('Revenus, faite')
    expect(plain((income('Léa') as HTMLInputElement).value)).toBe('1 400,50 €')
    expect(quiet()).toBe('')
  })

  it('montre les revenus déjà dits et n’écrit pas un revenu inchangé', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat({ income: euros(260_000) }), partnerSeat()] }))
    expect(plain((income('Sam') as HTMLInputElement).value)).toBe('2 600 €')
    await user.click(income('Sam'))
    await user.clear(income('Sam'))
    await user.type(income('Sam'), '2600{Enter}')
    await user.tab()
    expect(api.sent).toEqual([])
  })

  it('un brouillon aux deux revenus resté sur « Revenus » (avancée perdue) passe aux charges d’un « Entrée »', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat({ income: euros(260_000) }), partnerSeat({ income: euros(140_000) })] }))
    await user.type(income('Léa'), '{Enter}')
    await waitFor(() => expect(stepNamed('Charges').getAttribute('aria-current')).toBe('step'))
    expect(api.sent.map(({ method, body }) => [method, body])).toEqual([['PATCH', { step: 'charges', theme: 1 }]])
  })

  it('traverser les champs d’un brouillon complet ne le fait pas avancer : seul « Entrée » le fait', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat({ income: euros(260_000) }), partnerSeat({ income: euros(140_000) })] }))
    await user.click(income('Sam'))
    await user.tab()
    await user.tab()
    expect(api.sent).toEqual([])
    expect(stepNamed('Revenus').getAttribute('aria-current')).toBe('step')
  })

  it('accepte un revenu de 0 €', async () => {
    const { api, user } = await opens()
    await user.type(income('Sam'), '0{Enter}')
    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(api.sent[0]?.body).toEqual({ amount: euros(0) })
  })

  it.each(['-5', '100000', 'deux mille', '12,345'])('refuse « %s » sans rien envoyer, et dit pourquoi', async (typed) => {
    const { api, user } = await opens()
    await user.type(income('Sam'), `${typed}{Enter}`)
    expect(income('Sam').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').textContent).toBe('Un montant de 0 à 99 999 €.')
    await user.tab()
    expect(api.sent).toEqual([])
    await user.clear(income('Sam'))
    await user.type(income('Sam'), '2600{Enter}')
    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(income('Sam').getAttribute('aria-invalid')).toBeNull()
  })

  it('dans un foyer seul, fait nommer l’autre avant son revenu', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat()] }))
    const name = screen.getByRole('textbox', { name: 'Et l’autre, son prénom ?' })
    await user.type(name, '{Enter}')
    expect(screen.getByRole('alert').textContent).toBe('Un prénom, en lettres : 30 au plus.')
    await user.type(name, '  Léa {Enter}')
    expect(await screen.findByRole('textbox', { name: 'Léa gagne' })).toBeTruthy()
    expect(api.sent).toEqual([{ method: 'POST', path: '/budget/seats', ifMatch: null, key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), display_name: 'Léa' } }])
  })

  it('nomme une place vide après un départ, sans en créer une autre', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat(), partnerSeat({ display_name: null, linked: false })] }))
    serveur.use(
      http.post(`${API}/budget/seats`, async ({ request }) => {
        api.sent.push({ method: 'POST', path: '/budget/seats', ifMatch: null, key: null, body: await request.json() })
        api.draft = { ...api.draft, places: [seat(), partnerSeat()] }
        return HttpResponse.json({ id: LEA_SEAT, slot: 2, display_name: 'Léa', linked: false }, { status: 201 })
      }),
    )
    await user.type(screen.getByRole('textbox', { name: 'Et l’autre, son prénom ?' }), 'Léa{Enter}')
    await user.type(await screen.findByRole('textbox', { name: 'Léa gagne' }), '1400{Enter}')
    await waitFor(() => expect(api.sent.at(-1)?.path).toBe(`/budget/seats/${LEA_SEAT}/income`))
  })

  it('un prénom refusé par l’API se dit sous le champ, sans « Réessayer »', async () => {
    const { user } = await opens(setupDraft({ places: [seat()] }))
    serveur.use(http.post(`${API}/budget/seats`, () => HttpResponse.json({ type: 'about:blank', title: 'Refusé', status: 422, detail: 'Ce prénom n’est pas accepté.', instance: 'r2', code: 'prenom_invalide' }, { status: 422, headers: { 'Content-Type': 'application/problem+json' } })))
    await user.type(screen.getByRole('textbox', { name: 'Et l’autre, son prénom ?' }), 'Léa2{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Un prénom, en lettres : 30 au plus.')
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
  })

  it('Léa a changé le brouillon entre-temps : l’écriture est refusée, l’écran le recharge et Popote le dit', async () => {
    const { api, user } = await opens()
    api.draft = { ...api.draft, plan_version: 7, places: api.draft.places.map((place) => (place.is_me ? place : { ...place, income: euros(150_000) })) }
    await user.type(income('Sam'), '2600{Enter}')
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
    expect(plain((income('Léa') as HTMLInputElement).value)).toBe('1 500 €')
    expect((income('Sam') as HTMLInputElement).value).toBe('')
    expect(quiet()).toBe('')
    await user.type(income('Sam'), '2600{Enter}')
    await waitFor(() => expect(api.sent.filter((sent) => sent.method === 'PUT').map((sent) => sent.ifMatch)).toEqual(['"v3"', '"v7"']))
  })

  it('un brouillon périmé qui porte déjà la saisie ne dit rien : c’est noté', async () => {
    const { api, user } = await opens()
    api.draft = { ...api.draft, plan_version: 4, places: api.draft.places.map((place) => (place.is_me ? { ...place, income: euros(260_000) } : place)) }
    await user.type(income('Sam'), '2600{Enter}')
    await waitFor(() => expect(api.sent).toHaveLength(1))
    await waitFor(() => expect(plain((income('Sam') as HTMLInputElement).value)).toBe('2 600 €'))
    expect(bubbleText()).toBe('On pose le budget ? Dis-moi vos revenus nets, à tous les deux.')
    expect(quiet()).toBe('')
  })

  it('hors ligne : « En attente. », puis l’écriture part seule, une fois, au retour du réseau', async () => {
    const { api, user } = await opens()
    onlineManager.setOnline(false)
    await user.type(income('Sam'), '2600{Enter}')
    await waitFor(() => expect(writeLine()).toBe('En attente.'))
    expect(api.sent).toEqual([])
    onlineManager.setOnline(true)
    await waitFor(() => expect(api.sent).toHaveLength(1))
    await waitFor(() => expect(quiet()).toBe(''))
  })

  describe('sans réponse de l’API', () => {
    // Le réseau tombe pour les revenus : chaque envoi est noté, aucun n'a de réponse. Rétabli, l'envoi va au faux brouillon.
    function silent(api: { sent: Sent[] }) {
      const network = { down: true }
      serveur.use(
        http.put(`${API}/budget/seats/:seatId/income`, ({ request }) => {
          if (!network.down) return undefined
          api.sent.push({ method: 'PUT', path: new URL(request.url).pathname, ifMatch: null, key: null, body: null })
          return HttpResponse.error()
        }),
      )
      return network
    }

    it('reprend deux fois, puis « Je vérifie… » relit le brouillon : la saisie y est, c’est noté', async () => {
      const { api, user } = await opens()
      silent(api)
      let answer: () => void = () => undefined
      const answered = new Promise<void>((resolve) => (answer = resolve))
      serveur.use(
        http.get(`${API}/budget/setup`, async () => {
          await answered
          return HttpResponse.json({ ...api.draft, plan_version: 4, places: api.draft.places.map((place) => (place.is_me ? { ...place, income: euros(260_000) } : place)) })
        }),
      )
      await user.type(income('Sam'), '2600{Enter}')
      await waitFor(() => expect(writeLine('Sam')).toBe('Je vérifie…'))
      expect(api.sent).toHaveLength(3)
      answer()
      await waitFor(() => expect(writeLine('Sam')).toBe(''))
      expect(plain((income('Sam') as HTMLInputElement).value)).toBe('2 600 €')
    })

    it('la saisie n’y est pas : « Pas sûr que ce soit noté. », et « Réessayer » rejoue la même écriture', async () => {
      const { api, user } = await opens()
      const network = silent(api)
      await user.type(income('Sam'), '2600{Enter}')
      await waitFor(() => expect(writeLine('Sam')).toBe('Pas sûr que ce soit noté.'))
      expect(screen.queryByRole('button', { name: 'Vérifier' })).toBeNull()
      expect(plain((income('Sam') as HTMLInputElement).value)).toBe('2600')
      network.down = false
      await user.click(screen.getByRole('button', { name: 'Réessayer' }))
      await waitFor(() => expect(writeLine('Sam')).toBe(''))
      expect(api.sent).toHaveLength(4)
      expect(api.sent[3]).toEqual({ method: 'PUT', path: `/budget/seats/${SAM_SEAT}/income`, ifMatch: '"v3"', key: null, body: { amount: euros(260_000) } })
      expect(plain((income('Sam') as HTMLInputElement).value)).toBe('2 600 €')
    })

    it('la relecture échoue aussi : « Vérifier » relit sans rien écrire', async () => {
      const { api, user } = await opens()
      silent(api)
      serveur.use(http.get(`${API}/budget/setup`, () => HttpResponse.error()))
      await user.type(income('Sam'), '2600{Enter}')
      await waitFor(() => expect(writeLine('Sam')).toBe('Pas sûr que ce soit noté.'))
      expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
      const writes = api.sent.length
      serveur.use(http.get(`${API}/budget/setup`, () => HttpResponse.json({ ...api.draft, plan_version: 4, places: api.draft.places.map((place) => (place.is_me ? { ...place, income: euros(260_000) } : place)) })))
      await user.click(screen.getByRole('button', { name: 'Vérifier' }))
      await waitFor(() => expect(writeLine('Sam')).toBe(''))
      expect(api.sent).toHaveLength(writes)
    })
  })

  it('refusée par l’API : « Pas noté. » et « Réessayer »', async () => {
    const { api, user } = await opens()
    serveur.use(http.put(`${API}/budget/seats/:seatId/income`, () => HttpResponse.json({ type: 'about:blank', title: 'Interdit', status: 403, detail: 'Non.', instance: 'r3', code: 'revenu_de_l_autre' }, { status: 403, headers: { 'Content-Type': 'application/problem+json' } }), { once: true }))
    await user.type(income('Léa'), '1400{Enter}')
    await waitFor(() => expect(writeLine('Léa')).toBe('Pas noté.'))
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(writeLine('Léa')).toBe(''))
    expect(api.sent).toHaveLength(1)
    expect(plain((income('Léa') as HTMLInputElement).value)).toBe('1 400 €')
  })

  it('chaque revenu garde son sort : celui de Léa noté, celui de Sam reste « Pas noté. » sous son champ jusqu’à « Réessayer »', async () => {
    const { api, user } = await opens()
    const refused = () => HttpResponse.json({ type: 'about:blank', title: 'Panne', status: 500, detail: 'Panne.', instance: 'r5', code: 'erreur_interne' }, { status: 500, headers: { 'Content-Type': 'application/problem+json' } })
    serveur.use(http.put(`${API}/budget/seats/:seatId/income`, refused, { once: true }), http.put(`${API}/budget/seats/:seatId/income`, refused, { once: true }))
    await user.type(income('Sam'), '2600{Enter}')
    await user.type(income('Léa'), '1400{Enter}')
    await waitFor(() => expect([writeLine('Sam'), writeLine('Léa')]).toEqual(['Pas noté.', 'Pas noté.']))
    await user.click(within(income('Léa').closest('li') as HTMLElement).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(plain((income('Léa') as HTMLInputElement).value)).toBe('1 400 €'))
    expect([writeLine('Sam'), writeLine('Léa')]).toEqual(['Pas noté.', ''])
    expect(screen.getAllByRole('button', { name: 'Réessayer' })).toHaveLength(1)
    expect(stepNamed('Revenus').getAttribute('aria-current')).toBe('step')
    await user.click(within(income('Sam').closest('li') as HTMLElement).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(stepNamed('Charges').getAttribute('aria-current')).toBe('step'))
    expect(quiet()).toBe('')
    expect(api.sent.map(({ method, path }) => `${method} ${path}`)).toEqual([`PUT /budget/seats/${LEA_SEAT}/income`, `PUT /budget/seats/${SAM_SEAT}/income`, 'PATCH /budget/plan'])
  })

  it('l’avancée vers les charges suit la même politique : refusée, « Réessayer » la rejoue avec la même clé', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat({ income: euros(260_000) }), partnerSeat()] }))
    serveur.use(http.patch(`${API}/budget/plan`, async ({ request }) => {
      api.sent.push({ method: 'PATCH', path: '/budget/plan', ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key'), body: await request.json() })
      return HttpResponse.json({ type: 'about:blank', title: 'Panne', status: 500, detail: 'Panne.', instance: 'r4', code: 'erreur_interne' }, { status: 500, headers: { 'Content-Type': 'application/problem+json' } })
    }, { once: true }))
    await user.type(income('Léa'), '1400{Enter}')
    await waitFor(() => expect(writeLine()).toBe('Pas noté.'))
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(stepNamed('Charges').getAttribute('aria-current')).toBe('step'))
    const advances = api.sent.filter((sent) => sent.method === 'PATCH')
    expect(advances).toHaveLength(2)
    expect(advances[1]?.key).toBe(advances[0]?.key)
  })

  it('ne garde rien dans le stockage du navigateur', async () => {
    const { user } = await opens()
    await user.type(income('Sam'), '2600{Enter}')
    await user.type(income('Léa'), '1400{Enter}')
    await waitFor(() => expect(stepNamed('Charges').getAttribute('aria-current')).toBe('step'))
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it('n’a aucune faute d’accessibilité détectable, vide comme en erreur', async () => {
    const { container, user } = await opens()
    expect(await verifieAxe(container)).toEqual([])
    await user.type(income('Sam'), 'abc{Enter}')
    expect(income('Sam').getAttribute('aria-invalid')).toBe('true')
    expect(await verifieAxe(container)).toEqual([])
  })
})
