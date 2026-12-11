import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CurrentProposal } from '../../api/ressources/budget-proposals'
import { verifieAxe } from '../../test/axe'
import { euros, LEA_SEAT, partnerSeat, SAM_SEAT, seat, setupDraft } from '../../test/budget'
import { API, bubbleText, fakeDraft, mount, plain, problem, SAM } from '../../test/budget-setup'
import { fakeSettings, posedSetup, proposal, PROPOSAL } from '../../test/budget-settings'

// Les réglages du budget (spec du monde Budget, § 12 et § 12.1) sur le vrai arbre de routes : seul le réseau est simulé, par un faux
// plan qui tient ses versions et ses propositions comme l'API.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => {
  serveur.resetHandlers()
  localStorage.clear()
  sessionStorage.clear()
})
afterAll(() => serveur.close())

const KEY = expect.stringMatching(/^"[0-9a-f-]{36}"$/)

const list = () => screen.getByRole('list', { name: 'Les réglages' })
const setting = (name: string) => within(list()).getByRole('listitem', { name })
const settingText = (name: string) => plain(setting(name).textContent)
const incomeField = () => within(setting('Revenus')).getByLabelText('Ton revenu net par mois')
const note = () => screen.getByRole('region', { name: 'La proposition' })
const noNote = () => expect(screen.queryByRole('region', { name: 'La proposition' })).not.toBeInTheDocument()
const incomeWrites = (api: { sent: { path: string }[] }) => api.sent.filter((sent) => sent.path.endsWith('/income'))
const theirs = (overrides: Parameters<typeof proposal>[0] = {}) => proposal({ author_seat_id: LEA_SEAT, author_name: 'Léa', i_am_author: false, ...overrides })

async function opens(options: Parameters<typeof fakeSettings>[1] = {}) {
  const api = fakeSettings(serveur, options)
  const user = userEvent.setup()
  const rendu = mount({ at: '/budget/reglages' })
  await screen.findByRole('list', { name: 'Les réglages' }, { timeout: 4000 })
  return { api, user, ...rendu }
}

async function proposes(user: ReturnType<typeof userEvent.setup>, typed: string) {
  await user.click(within(setting('Revenus')).getByRole('button', { name: 'Changer le mien' }))
  await user.clear(incomeField())
  await user.type(incomeField(), typed)
  await user.click(within(setting('Revenus')).getByRole('button', { name: 'C’est bon' }))
}

describe('Les réglages du budget', () => {
  it('disent ce qui est posé : les revenus, le sien d’abord, les charges à deux et leur total, la mémoire d’un an', async () => {
    const { container } = await opens()
    expect(document.title).toBe('Réglages du budget · Popote')
    expect(screen.getByRole('heading', { level: 1, name: 'Réglages du budget' })).toBeInTheDocument()
    expect(bubbleText()).toBe('Réglages du budget. Tout ce qu’on a posé ensemble est ici. Tu changes ce que tu veux.')
    expect(settingText('Revenus')).toContain('2 600 € et 1 400 € nets par mois')
    expect(settingText('Charges à deux')).toContain('3 charges, 1 070 € par mois')
    expect(settingText('Mémoire')).toContain('Je garde vos opérations 1 an, puis seulement les totaux de chaque mois.')
    noNote()
    expect(screen.getByRole('link', { name: 'Retour au budget' })).toHaveAttribute('href', '/budget')
    await verifieAxe(container)
  })

  it('disent une charge à deux au singulier, aucune quand il n’y en a pas, et un revenu seul', async () => {
    const setup = posedSetup()
    const { unmount } = await opens({ setup: { ...setup, charges: setup.charges.slice(1, 2), totals: { ...setup.totals, shared: euros(6_000) }, places: [setup.places[0]!] } })
    expect(settingText('Charges à deux')).toContain('1 charge, 60 € par mois')
    expect(settingText('Revenus')).toContain('2 600 € net par mois')
    unmount()
    await opens({ setup: { ...setup, charges: setup.charges.slice(3), totals: { ...setup.totals, shared: euros(0) } } })
    expect(settingText('Charges à deux')).toContain('Aucune charge à deux.')
  })

  it('mènent à « Poser le budget » tant que le budget n’est pas posé', async () => {
    fakeDraft(serveur, setupDraft())
    serveur.use(http.get(`${API}/budget/proposals/current`, () => HttpResponse.json({ proposal: null, last_answered: null })))
    mount({ at: '/budget/reglages' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Poser le budget' }, { timeout: 4000 })).toBeInTheDocument()
  })
})

describe('Changer son revenu', () => {
  it('est une proposition à l’autre : le revenu part à la version lue, puis l’écran dit à partir de quand et les nouveaux virements', async () => {
    const { api, user, container } = await opens()
    await proposes(user, '2 800')
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa. Si c’est d’accord, à partir de décembre : toi 714 €, Léa 357 €.'))
    expect(incomeWrites(api)).toEqual([{ method: 'PUT', path: `/budget/seats/${SAM_SEAT}/income`, ifMatch: '"v7"', key: null, body: { amount: { amount_cents: 280_000, currency: 'EUR' } } }])
    // Tant que Léa n'a pas répondu, ce qui touche aux virements attend : une seule proposition à la fois.
    expect(settingText('Revenus')).toContain('En attente de Léa')
    expect(settingText('Revenus')).toContain('2 800 € et 1 400 € nets par mois')
    expect(within(setting('Revenus')).queryByRole('button', { name: 'Changer le mien' })).not.toBeInTheDocument()
    await verifieAxe(container)
  })

  it('après le 29, vaut le mois d’après : l’écran dit le mois que l’API rend', async () => {
    const { user } = await opens({ effectiveMonth: '2027-01-01' })
    await proposes(user, '2800')
    await waitFor(() => expect(plain(note().textContent)).toContain('Si c’est d’accord, à partir de janvier : toi 714 €, Léa 357 €.'))
  })

  it('vaut accord d’office quand l’autre n’a encore rien accepté : pas de proposition, le revenu changé se lit tout de suite', async () => {
    const setup = posedSetup()
    const { api, user } = await opens({ setup: { ...setup, places: [setup.places[0]!, partnerSeat({ income: euros(140_000), linked: false })] } })
    await proposes(user, '2 800')
    await waitFor(() => expect(settingText('Revenus')).toContain('2 800 € et 1 400 € nets par mois'))
    noNote()
    expect(within(setting('Revenus')).getByRole('button', { name: 'Changer le mien' })).toBeInTheDocument()
    expect(incomeWrites(api)).toHaveLength(1)
  })

  it('refuse un montant illisible sans rien envoyer, et « Annuler » rend la ligne telle quelle, le focus sur « Changer le mien »', async () => {
    const { api, user } = await opens()
    await proposes(user, 'beaucoup')
    expect(incomeField()).toHaveAccessibleDescription('Un montant de 0 à 99 999 €.')
    await user.click(within(setting('Revenus')).getByRole('button', { name: 'Annuler' }))
    expect(within(setting('Revenus')).queryByLabelText('Ton revenu net par mois')).not.toBeInTheDocument()
    expect(within(setting('Revenus')).getByRole('button', { name: 'Changer le mien' })).toHaveFocus()
    expect(settingText('Revenus')).toContain('2 600 € et 1 400 € nets par mois')
    expect(incomeWrites(api)).toEqual([])
  })

  it('ouvre le champ sur le revenu posé, et n’envoie rien s’il ne change pas', async () => {
    const { api, user } = await opens()
    await user.click(within(setting('Revenus')).getByRole('button', { name: 'Changer le mien' }))
    expect(plain((incomeField() as HTMLInputElement).value)).toBe('2 600 €')
    expect(incomeField()).toHaveFocus()
    await user.click(within(setting('Revenus')).getByRole('button', { name: 'C’est bon' }))
    expect(within(setting('Revenus')).queryByLabelText('Ton revenu net par mois')).not.toBeInTheDocument()
    expect(incomeWrites(api)).toEqual([])
  })

  it('Léa a proposé entre-temps : rien n’est écrit, l’écran relit et dit sa proposition', async () => {
    const { api, user } = await opens()
    api.current = { proposal: theirs(), last_answered: null }
    await proposes(user, '2 800')
    await waitFor(() => expect(plain(note().textContent)).toContain('Léa propose un changement.'))
    expect(settingText('Revenus')).toContain('En attente de ta réponse')
    expect(settingText('Revenus')).toContain('2 600 € et 1 400 € nets par mois')
  })

  it('le plan a changé ailleurs (version périmée) : « Pas noté. », l’écran relit le plan, et rien ne repart tout seul', async () => {
    const { api, user } = await opens()
    const changed = { ...api.setup, plan_version: 8, places: [seat({ ...api.setup.places[0], income: euros(270_000) }), api.setup.places[1]!] }
    serveur.use(
      http.get(`${API}/budget/setup`, () => HttpResponse.json(changed)),
      http.put(`${API}/budget/seats/:seatId/income`, () => problem(409, 'plan_perime', { draft: changed })),
    )
    await proposes(user, '2 800')
    expect(await within(setting('Revenus')).findByText('Pas noté.')).toBeInTheDocument()
    expect(settingText('Revenus')).toContain('2 700 € et 1 400 € nets par mois')
    expect(within(setting('Revenus')).queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument()
  })

  it('sans réponse, relit le plan : le revenu y est, c’est donc proposé, sans second envoi', async () => {
    const { api, user } = await opens()
    let lost = true
    serveur.use(
      http.put(`${API}/budget/seats/:seatId/income`, async ({ request }) => {
        if (!lost) return
        lost = false
        // L'API a noté le revenu, puis la réponse s'est perdue en route.
        await fetch(request.url, { method: 'PUT', headers: request.headers, body: await request.text() })
        return HttpResponse.error()
      }),
    )
    await proposes(user, '2 800')
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa.'))
    expect(within(setting('Revenus')).queryByText('Pas sûr que ce soit noté.')).not.toBeInTheDocument()
    expect(incomeWrites(api)).toHaveLength(1)
  })

  it('sans réponse et absent du plan relu : « Pas sûr que ce soit noté. », puis « Réessayer » repart à la version relue', async () => {
    const { api, user } = await opens()
    serveur.use(http.put(`${API}/budget/seats/:seatId/income`, () => HttpResponse.error(), { once: true }))
    await proposes(user, '2 800')
    expect(await within(setting('Revenus')).findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    await user.click(within(setting('Revenus')).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa.'))
    expect(incomeWrites(api)).toEqual([expect.objectContaining({ ifMatch: '"v7"', body: { amount: { amount_cents: 280_000, currency: 'EUR' } } })])
  })
})

describe('Une proposition ouverte', () => {
  const mine = (): CurrentProposal => ({ proposal: proposal(), last_answered: null })
  const proposed = () => {
    const setup = posedSetup()
    return { ...setup, places: [seat({ ...setup.places[0], income: euros(280_000) }), setup.places[1]!] }
  }

  it('« Retirer ma proposition » la retire, avec une clé : le dernier budget accepté revient, et le revenu se change à nouveau', async () => {
    const { api, user, container } = await opens({ setup: proposed(), current: mine() })
    expect(settingText('Revenus')).toContain('En attente de Léa')
    await verifieAxe(container)
    await user.click(within(note()).getByRole('button', { name: 'Retirer ma proposition' }))
    await waitFor(noNote)
    expect(api.sent).toEqual([{ method: 'POST', path: `/budget/proposals/${PROPOSAL}/withdrawals`, ifMatch: null, key: KEY, body: null }])
    expect(settingText('Revenus')).toContain('2 600 € et 1 400 € nets par mois')
    expect(within(setting('Revenus')).getByRole('button', { name: 'Changer le mien' })).toBeInTheDocument()
  })

  it('le retrait sans réponse, même repris : la proposition relue attend encore, « Réessayer » renvoie la même clé', async () => {
    const { api, user } = await opens({ setup: proposed(), current: mine() })
    const lost: (string | null)[] = []
    // Le premier envoi et ses deux reprises automatiques se perdent en route.
    serveur.use(
      http.post(`${API}/budget/proposals/:id/withdrawals`, ({ request }) => {
        if (lost.length === 3) return
        lost.push(request.headers.get('Idempotency-Key'))
        return HttpResponse.error()
      }),
    )
    await user.click(within(note()).getByRole('button', { name: 'Retirer ma proposition' }))
    expect(await within(note()).findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    await user.click(within(note()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(noNote)
    expect(lost).toEqual([KEY, lost[0], lost[0]])
    expect(api.sent.map((sent) => sent.key)).toEqual([lost[0]])
  })

  it('Léa a répondu pendant le retrait : l’écran relit et dit sa réponse', async () => {
    const { api, user } = await opens({ setup: proposed(), current: mine() })
    api.current = { proposal: null, last_answered: proposal({ state: 'refused', answered_at: '2026-11-13T10:00:00Z', new_transfers: [] }) }
    await user.click(within(note()).getByRole('button', { name: 'Retirer ma proposition' }))
    await waitFor(() => expect(plain(note().textContent)).toBe('Léa a dit non pour ton revenu à 2 800 €.'))
  })

  it('celle de Léa : l’écran le dit et mène à l’écran Budget pour répondre ; ce qui touche aux virements attend', async () => {
    const { container } = await opens({ current: { proposal: theirs({ changes: [{ type: 'income', seat_id: LEA_SEAT, before_cents: 140_000, after_cents: 150_000 }] }), last_answered: null } })
    expect(plain(note().textContent)).toContain('Léa propose un changement.')
    expect(within(note()).getByRole('link', { name: 'Voir' })).toHaveAttribute('href', '/budget')
    expect(within(note()).queryByRole('button', { name: 'Retirer ma proposition' })).not.toBeInTheDocument()
    expect(settingText('Revenus')).toContain('En attente de ta réponse')
    await verifieAxe(container)
  })
})

describe('La dernière réponse', () => {
  it('« Léa a dit non » : l’auteur le lit, avec ce qu’il proposait ; le revenu se change à nouveau', async () => {
    await opens({ current: { proposal: null, last_answered: proposal({ state: 'refused', answered_at: '2026-11-13T10:00:00Z', new_transfers: [] }) } })
    expect(plain(note().textContent)).toBe('Léa a dit non pour ton revenu à 2 800 €.')
    expect(within(setting('Revenus')).getByRole('button', { name: 'Changer le mien' })).toBeInTheDocument()
  })

  it('un refus d’un autre changement : seulement « Léa a dit non. »', async () => {
    await opens({ current: { proposal: null, last_answered: proposal({ state: 'refused', changes: [{ type: 'share_rule' }], new_transfers: [] }) } })
    expect(plain(note().textContent)).toBe('Léa a dit non.')
  })

  it('se tait sur un retrait, un accord, et sur un refus dont je ne suis pas l’auteur', async () => {
    for (const last_answered of [proposal({ state: 'withdrawn' }), proposal({ state: 'accepted' }), theirs({ state: 'refused' })]) {
      const { unmount } = await opens({ current: { proposal: null, last_answered } })
      expect(screen.queryByRole('region', { name: 'La proposition' })).not.toBeInTheDocument()
      unmount()
    }
  })
})
