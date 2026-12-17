import { onlineManager } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Setup } from '../../api/ressources/budget-setup'
import { verifieAxe } from '../../test/axe'
import { euros, LEA_SEAT, partnerSeat, SAM_SEAT, seat, setupDraft, tonesIn } from '../../test/budget'
import { API, bubbleText, fakeDraft as fakeApi, mount, plain, SAM, type Sent } from '../../test/budget-setup'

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

const income = (name: string) => screen.getByRole('textbox', { name: `${name} gagne` })
const lines = (owner: HTMLElement) => within(owner).getAllByRole('status').map((line) => plain(line.textContent))
// La petite ligne sous le champ d'une personne ; sans nom, la dernière de la section, sous le bloc (l'avancée, l'attente du réseau).
const writeLine = (name?: string) =>
  (name === undefined ? lines(screen.getByRole('region', { name: 'Les revenus' })).at(-1) : lines(income(name).closest('li') as HTMLElement)[0]) ?? null
const quiet = () => lines(screen.getByRole('region', { name: 'Les revenus' })).join('')
const stepNamed = (name: string) => within(screen.getByRole('list', { name: 'Les étapes' })).getByText(name).closest('li') as HTMLElement

const fakeDraft = (draft?: Setup) => fakeApi(serveur, draft)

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

  it('chaque colonne a la couleur de sa personne au foyer ; une place encore sans personne, la première libre', async () => {
    await opens(setupDraft({ places: [seat({ color_slot: 4 }), partnerSeat({ color_slot: null })] }))
    expect(tonesIn(screen.getByRole('region', { name: 'Les revenus' }))).toEqual(['rose', 'jaune'])
  })

  it('note les deux revenus, chacun sur la version lue, puis passe aux charges', async () => {
    const { api, user } = await opens()
    await user.type(income('Sam'), '2 600')
    await user.tab()
    await waitFor(() => expect(plain((income('Sam') as HTMLInputElement).value)).toBe('2 600 €'))
    await user.type(income('Léa'), '1400{Enter}')
    await waitFor(() => expect(stepNamed('Charges').getAttribute('aria-current')).toBe('step'))
    expect(api.sent).toEqual([
      { method: 'PUT', path: `/budget/seats/${SAM_SEAT}/income`, ifMatch: '"v3"', key: null, body: { amount: euros(260_000) } },
      { method: 'PUT', path: `/budget/seats/${LEA_SEAT}/income`, ifMatch: '"v4"', key: null, body: { amount: euros(140_000) } },
      { method: 'PATCH', path: '/budget/plan', ifMatch: '"v5"', key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { step: 'charges', theme: 1 } },
    ])
    expect(bubbleText()).toBe('Noté ! Les charges, maintenant : un thème à la fois.')
    expect(plain(stepNamed('Revenus').textContent)).toBe('Revenus, faite')
    // Les revenus notés laissent la place au premier thème des charges, qui prend le focus du champ parti avec eux.
    expect(await screen.findByRole('heading', { level: 2, name: 'Logement' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Les revenus' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Logement' })).toHaveFocus())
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

  it('le revenu de l’autre que l’API ne laisse pas dire se lit sans s’écrire, et dit à qui c’est de le dire', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat(), partnerSeat({ income_editable: false })] }))
    expect(income('Léa')).toHaveAttribute('readonly')
    expect(income('Léa')).toHaveAccessibleDescription('C’est à Léa de le dire.')
    expect(income('Sam')).not.toHaveAttribute('readonly')
    await user.type(income('Léa'), '1400{Enter}')
    await user.tab()
    expect((income('Léa') as HTMLInputElement).value).toBe('')
    expect(api.sent).toEqual([])
  })

  it('le revenu que l’autre a déjà dit se lit sans redire que c’est à lui de le dire', async () => {
    await opens(setupDraft({ places: [seat(), partnerSeat({ income_editable: false, income: euros(278_540) })] }))
    expect(plain((income('Léa') as HTMLInputElement).value)).toBe('2 785,40 €')
    expect(income('Léa')).toHaveAttribute('readonly')
    expect(income('Léa')).not.toHaveAccessibleDescription()
  })

  it('le revenu que l’autre a confirmé se montre tel qu’il l’a dit', async () => {
    await opens(setupDraft({ places: [seat(), partnerSeat({ income: euros(140_000), income_confirmed: true, income_editable: false })] }))
    expect(plain((income('Léa') as HTMLInputElement).value)).toBe('1 400 €')
    expect(income('Léa')).toHaveAttribute('readonly')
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

  it.each(['-5', '100000', 'deux mille', '12,345', '2 600,50'])('refuse « %s » sans rien envoyer, et dit pourquoi', async (typed) => {
    const { api, user } = await opens()
    await user.type(income('Sam'), `${typed}{Enter}`)
    expect(income('Sam').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').textContent).toBe('Un montant en euros entiers, de 0 à 99 999 €.')
    await user.tab()
    expect(api.sent).toEqual([])
    await user.clear(income('Sam'))
    await user.type(income('Sam'), '2600{Enter}')
    await waitFor(() => expect(api.sent).toHaveLength(1))
    expect(income('Sam').getAttribute('aria-invalid')).toBeNull()
  })

  it('dans un foyer seul, fait nommer l’autre avant son revenu', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat()] }))
    const name = screen.getByRole('textbox', { name: 'Et l’autre, son prénom\u202f?' })
    await user.type(name, '{Enter}')
    expect(screen.getByRole('alert').textContent).toBe('Un prénom, en lettres\u202f: 30 au plus.')
    await user.type(name, '  Léa {Enter}')
    expect(await screen.findByRole('textbox', { name: 'Léa gagne' })).toBeTruthy()
    expect(api.sent).toEqual([{ method: 'POST', path: '/budget/seats', ifMatch: null, key: expect.stringMatching(/^"[0-9a-f-]{36}"$/), body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), display_name: 'Léa' } }])
  })

  it('Tab après le prénom de l’autre mène à son revenu, une fois la place nommée (§ 18)', async () => {
    const { user } = await opens(setupDraft({ places: [seat()] }))
    await user.type(screen.getByRole('textbox', { name: 'Et l’autre, son prénom\u202f?' }), 'Samuel-Étienne')
    await user.tab()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Samuel-Étienne gagne' })))
  })

  it('le revenu de l’autre ne reprend pas le focus parti ailleurs pendant que sa place se nomme', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat()] }))
    let name: (() => void) | undefined
    serveur.use(
      http.post(`${API}/budget/seats`, async () => {
        await new Promise<void>((resolve) => (name = resolve))
        api.draft = { ...api.draft, places: [seat(), partnerSeat()] }
        return HttpResponse.json({ id: LEA_SEAT, slot: 2, display_name: 'Léa', linked: false }, { status: 201 })
      }),
    )
    await user.type(screen.getByRole('textbox', { name: 'Et l’autre, son prénom\u202f?' }), 'Léa')
    await user.tab()
    await waitFor(() => expect(name).toBeDefined())
    await user.tab()
    const elsewhere = document.activeElement
    name?.()
    await screen.findByRole('textbox', { name: 'Léa gagne' })
    expect(document.activeElement).toBe(elsewhere)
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
    await user.type(screen.getByRole('textbox', { name: 'Et l’autre, son prénom\u202f?' }), 'Léa{Enter}')
    await user.type(await screen.findByRole('textbox', { name: 'Léa gagne' }), '1400{Enter}')
    await waitFor(() => expect(api.sent.at(-1)?.path).toBe(`/budget/seats/${LEA_SEAT}/income`))
  })

  it('un prénom refusé par l’API se dit sous le champ, sans « Réessayer »', async () => {
    const { user } = await opens(setupDraft({ places: [seat()] }))
    serveur.use(http.post(`${API}/budget/seats`, () => HttpResponse.json({ type: 'about:blank', title: 'Refusé', status: 422, detail: 'Ce prénom n’est pas accepté.', instance: 'r2', code: 'prenom_invalide' }, { status: 422, headers: { 'Content-Type': 'application/problem+json' } })))
    await user.type(screen.getByRole('textbox', { name: 'Et l’autre, son prénom\u202f?' }), 'Léa2{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe('Un prénom, en lettres\u202f: 30 au plus.')
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
  })

  it('Léa note son revenu pendant que Sam tape le sien : celui de Sam repart sur la version rendue, les deux sont notés', async () => {
    const { api, user } = await opens()
    api.draft = { ...api.draft, plan_version: 7, places: api.draft.places.map((place) => (place.is_me ? place : { ...place, income: euros(180_050) })) }
    await user.type(income('Sam'), '2100{Enter}')
    await waitFor(() => expect(stepNamed('Charges').getAttribute('aria-current')).toBe('step'))
    expect(api.sent.map(({ method, path, ifMatch, body }) => [method, path, ifMatch, body])).toEqual([
      ['PUT', `/budget/seats/${SAM_SEAT}/income`, '"v3"', { amount: euros(210_000) }],
      ['PUT', `/budget/seats/${SAM_SEAT}/income`, '"v7"', { amount: euros(210_000) }],
      ['PATCH', '/budget/plan', '"v8"', { step: 'charges', theme: 1 }],
    ])
    expect(api.draft.places.map((place) => place.income?.amount_cents)).toEqual([210_000, 180_050])
    expect(bubbleText()).toBe('Noté ! Les charges, maintenant : un thème à la fois.')
  })

  it('Léa a posé le budget pendant que Sam tapait son revenu : le revenu ne repart pas, sur un budget posé ce serait une proposition', async () => {
    const { api, user } = await opens(setupDraft({ places: [seat({ income: euros(260_000) }), partnerSeat({ income: euros(140_000) })] }))
    api.draft = { ...api.draft, plan_version: 7, state: 'posed', share_rule: 'income' }
    await user.click(income('Sam'))
    await user.clear(income('Sam'))
    await user.type(income('Sam'), '2700{Enter}')
    // Relu posé, l'écran mène au Budget : un revenu rejoué partirait avant, ou juste après.
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Poser le budget' })).toBeNull())
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(api.sent.map(({ method, ifMatch }) => [method, ifMatch])).toEqual([['PUT', '"v3"']])
  })

  it('Léa a corrigé le revenu de Sam entre-temps : l’écriture est refusée, l’écran le recharge et Popote le dit', async () => {
    const { api, user } = await opens()
    api.draft = { ...api.draft, plan_version: 7, places: api.draft.places.map((place) => (place.is_me ? { ...place, income: euros(250_000) } : { ...place, income: euros(150_000) })) }
    await user.type(income('Sam'), '2600{Enter}')
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
    expect(plain((income('Léa') as HTMLInputElement).value)).toBe('1 500 €')
    expect(plain((income('Sam') as HTMLInputElement).value)).toBe('2 500 €')
    expect(quiet()).toBe('')
    expect(api.sent).toHaveLength(1)
    await user.clear(income('Sam'))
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

    it('« Réessayer » toujours sans réseau : le focus attend sur la ligne, qui redit « Pas sûr… » et rend « Réessayer »', async () => {
      const { api, user } = await opens()
      silent(api)
      await user.type(income('Sam'), '2600{Enter}')
      await waitFor(() => expect(writeLine('Sam')).toBe('Pas sûr que ce soit noté.'))
      const writes = api.sent.length
      await user.click(screen.getByRole('button', { name: 'Réessayer' }))
      await waitFor(() => expect(api.sent.length).toBeGreaterThan(writes))
      await waitFor(() => expect(writeLine('Sam')).toBe('Pas sûr que ce soit noté.'))
      // La ligne d'écriture : la phrase et son bouton.
      expect(screen.getByRole('button', { name: 'Réessayer' }).parentElement).toHaveFocus()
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

    it('« Vérifier » ne trouve pas la saisie : « Réessayer » prend sa place, sous le focus', async () => {
      const { api, user } = await opens()
      silent(api)
      const reading = { down: true }
      serveur.use(http.get(`${API}/budget/setup`, () => (reading.down ? HttpResponse.error() : undefined)))
      await user.type(income('Sam'), '2600{Enter}')
      await waitFor(() => expect(writeLine('Sam')).toBe('Pas sûr que ce soit noté.'))
      reading.down = false
      await user.click(screen.getByRole('button', { name: 'Vérifier' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Réessayer' })).toHaveFocus())
      expect(writeLine('Sam')).toBe('Pas sûr que ce soit noté.')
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
    expect(await screen.findByRole('heading', { level: 2, name: 'Logement' })).toBeTruthy()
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
