import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CurrentProposal, ProposedChange } from '../../api/ressources/budget-proposals'
import { verifieAxe } from '../../test/axe'
import { charge, euros, LEA_SEAT, partnerSeat, SAM_SEAT, seat, setupDraft } from '../../test/budget'
import { API, bubbleText, fakeDraft, mount, plain, problem, SAM } from '../../test/budget-setup'
import { chargeJson, currentLeftover, fakeSettings, labelRule, leftoverQuestion, posedSetup, proposal, PROPOSAL, recurringAdvance, RULE_PROPOSAL } from '../../test/budget-settings'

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
/** Le bouton d'une ligne, nommé par son titre : il l'ouvre. */
const rowButton = (name: string) => within(setting(name)).getByRole('button', { name })
/** Ce que dit une ligne sous son titre : la description de son bouton, les espaces insécables lissées. */
const rowSummary = (name: string) => plain(document.getElementById(rowButton(name).getAttribute('aria-describedby') ?? '')?.textContent ?? null)
const incomeField = () => within(setting('Revenus')).getByLabelText('Ton revenu net par mois')
const note = () => screen.getByRole('region', { name: 'La proposition' })
const noNote = () => expect(screen.queryByRole('region', { name: 'La proposition' })).not.toBeInTheDocument()
const incomeWrites = (api: { sent: { path: string }[] }) => api.sent.filter((sent) => sent.path.endsWith('/income'))
const shareWrites = (api: { sent: { path: string }[] }) => api.sent.filter((sent) => sent.path === '/budget/share')
const theirs = (overrides: Parameters<typeof proposal>[0] = {}) => proposal({ author_seat_id: LEA_SEAT, author_name: 'Léa', i_am_author: false, ...overrides })

async function opens(options: Parameters<typeof fakeSettings>[1] = {}) {
  const api = fakeSettings(serveur, options)
  const user = userEvent.setup()
  const rendu = mount({ at: '/budget/reglages' })
  await screen.findByRole('list', { name: 'Les réglages' }, { timeout: 4000 })
  return { api, user, ...rendu }
}

async function proposes(user: ReturnType<typeof userEvent.setup>, typed: string) {
  await user.click(within(setting('Revenus')).getByRole('button', { name: 'Revenus' }))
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
    expect(within(screen.getByRole('region', { name: 'Banque' })).getByRole('heading', { level: 2, name: 'Banque' })).toBeInTheDocument()
    const names = [
      'Comptes perso',
      'Le reste du mois',
      'Partage',
      'Revenus',
      'Charges à deux',
      'Charges perso',
      'Avances',
      'Ce que j’ai retenu',
      'Mémoire',
    ]
    expect(within(list()).getAllByRole('listitem')).toEqual(names.map((name) => setting(name)))
    for (const name of names) expect(within(setting(name)).getByRole('heading', { level: 2, name })).toBeInTheDocument()
    await waitFor(() => expect(settingText('Partage')).toContain('Selon les revenus : Sam 65 %, Léa 35 %'))
    expect(settingText('Le reste du mois')).toContain('On vous le demande chaque mois.')
    expect(settingText('Revenus')).toContain('2 600 € et 1 400 € nets par mois')
    expect(settingText('Charges à deux')).toContain('3 charges, 1 070 € par mois')
    expect(settingText('Charges perso')).toContain('Les charges de chacun')
    await waitFor(() => expect(settingText('Avances')).toContain('Aucune charge payée par avance chaque mois.'))
    expect(settingText('Mémoire')).toContain('Je garde vos opérations 1 an, puis seulement les totaux de chaque mois.')
    noNote()
    expect(screen.getByRole('link', { name: 'Retour au budget' })).toHaveAttribute('href', '/budget')
    await verifieAxe(container)
  })

  it('se lisent en liste compacte (capture 49) : la banque garde sa carte, chaque ligne dit son titre et son résumé et s’ouvre par son titre', async () => {
    const { user, container } = await opens({ labelRules: [labelRule()] })
    expect(screen.getByRole('region', { name: 'Banque' }).compareDocumentPosition(list()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Changer/ })).not.toBeInTheDocument()
    const share = rowButton('Partage')
    await waitFor(() => expect(share).toHaveAccessibleDescription('Selon les revenus\u202f: Sam 65\u202f%, Léa 35\u202f%'))
    expect(rowSummary('Revenus')).toBe('2 600 € et 1 400 € nets par mois')
    expect(rowSummary('Charges à deux')).toBe('3 charges, 1 070 € par mois')
    expect(rowButton('Charges perso')).toHaveAccessibleDescription('Les charges de chacun')
    expect(await within(setting('Le reste du mois')).findByRole('button', { name: 'Le reste du mois' })).toHaveAccessibleDescription('On vous le demande chaque mois.')
    expect(await within(setting('Ce que j’ai retenu')).findByRole('button', { name: 'Ce que j’ai retenu' })).toHaveAccessibleDescription('1 libellé appris')
    for (const name of ['Comptes perso', 'Le reste du mois', 'Partage', 'Revenus', 'Charges à deux', 'Charges perso', 'Ce que j’ai retenu']) {
      expect(rowButton(name)).toHaveAttribute('aria-expanded', 'false')
    }
    // Mémoire dit seulement ; sans avance répétée, Avances n'a rien à ouvrir.
    for (const name of ['Avances', 'Mémoire']) expect(within(setting(name)).queryByRole('button')).not.toBeInTheDocument()
    await user.click(share)
    expect(share).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById(share.getAttribute('aria-controls') ?? '')).toContainElement(within(setting('Partage')).getByRole('radio', { name: 'Selon les revenus' }))
    await verifieAxe(container)
    await user.click(share)
    expect(share).toHaveAttribute('aria-expanded', 'false')
    expect(share).not.toHaveAttribute('aria-controls')
    expect(within(setting('Partage')).queryByRole('radio')).not.toBeInTheDocument()
    expect(share).toHaveFocus()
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
    expect(within(setting('Revenus')).queryByRole('button', { name: 'Revenus' })).not.toBeInTheDocument()
    await waitFor(() => expect(setting('Revenus')).toHaveFocus())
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
    expect(within(setting('Revenus')).getByRole('button', { name: 'Revenus' })).toBeInTheDocument()
    expect(incomeWrites(api)).toHaveLength(1)
  })

  it('refuse un revenu avec des centimes sans rien envoyer : il se dit en euros entiers (§ 5.1)', async () => {
    const { api, user } = await opens()
    await proposes(user, '2 800,50')
    expect(incomeField()).toHaveAccessibleDescription('Un montant en euros entiers, de 0 à 99 999 €.')
    expect(incomeWrites(api)).toEqual([])
  })

  it('refuse un montant illisible sans rien envoyer, et « Annuler » rend la ligne telle quelle, le focus sur la ligne', async () => {
    const { api, user } = await opens()
    await proposes(user, 'beaucoup')
    expect(incomeField()).toHaveAccessibleDescription('Un montant en euros entiers, de 0 à 99 999 €.')
    await user.click(within(setting('Revenus')).getByRole('button', { name: 'Annuler' }))
    expect(within(setting('Revenus')).queryByLabelText('Ton revenu net par mois')).not.toBeInTheDocument()
    expect(within(setting('Revenus')).getByRole('button', { name: 'Revenus' })).toHaveFocus()
    expect(settingText('Revenus')).toContain('2 600 € et 1 400 € nets par mois')
    expect(incomeWrites(api)).toEqual([])
  })

  it('ouvre le champ sur le revenu posé, et n’envoie rien s’il ne change pas', async () => {
    const { api, user } = await opens()
    await user.click(within(setting('Revenus')).getByRole('button', { name: 'Revenus' }))
    expect(plain((incomeField() as HTMLInputElement).value)).toBe('2 600 €')
    expect(incomeField()).toHaveFocus()
    await user.click(within(setting('Revenus')).getByRole('button', { name: 'C’est bon' }))
    expect(within(setting('Revenus')).queryByLabelText('Ton revenu net par mois')).not.toBeInTheDocument()
    expect(incomeWrites(api)).toEqual([])
  })

  it('n’envoie rien non plus pour un revenu repris de l’ancienne appli avec ses centimes, laissé tel quel', async () => {
    const setup = posedSetup()
    const { api, user } = await opens({ setup: { ...setup, places: [seat({ ...setup.places[0], income: euros(213_456) }), setup.places[1]!] } })
    await user.click(within(setting('Revenus')).getByRole('button', { name: 'Revenus' }))
    expect(plain((incomeField() as HTMLInputElement).value)).toBe('2 134,56 €')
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

  it('les lignes que le plan porte déjà proposées le disent : le revenu, et les parts qui en suivent ; pas les charges', async () => {
    const { unmount } = await opens({ setup: proposed(), current: mine() })
    expect(settingText('Revenus')).toContain('Proposé : 2 800 € et 1 400 € nets par mois')
    await waitFor(() => expect(settingText('Partage')).toMatch(/Proposé : Selon les revenus : Sam \d+ %, Léa \d+ %/))
    expect(settingText('Charges à deux')).not.toContain('Proposé')
    unmount()
    // Moitié-moitié ne suit pas les revenus : les parts restent celles qui valent.
    await opens({ setup: { ...proposed(), share_rule: 'half' }, current: mine() })
    await waitFor(() => expect(settingText('Partage')).toContain('Moitié-moitié : Sam 50 %, Léa 50 %'))
    expect(settingText('Partage')).not.toContain('Proposé')
  })

  it('« Retirer ma proposition » la retire, avec une clé : le dernier budget accepté revient, le focus sur la liste, et le revenu se change à nouveau', async () => {
    const { api, user, container } = await opens({ setup: proposed(), current: mine() })
    expect(settingText('Revenus')).toContain('En attente de Léa')
    await verifieAxe(container)
    await user.click(within(note()).getByRole('button', { name: 'Retirer ma proposition' }))
    await waitFor(noNote)
    expect(api.sent).toEqual([{ method: 'POST', path: `/budget/proposals/${PROPOSAL}/withdrawals`, ifMatch: null, key: KEY, body: null }])
    // Le bouton part avec la note : le focus va à la liste, que le retrait a changée.
    expect(list()).toHaveFocus()
    expect(settingText('Revenus')).toContain('2 600 € et 1 400 € nets par mois')
    expect(within(setting('Revenus')).getByRole('button', { name: 'Revenus' })).toBeInTheDocument()
  })

  it('dit le mois où elle vaudrait, élidé : « à partir d’octobre »', async () => {
    await opens({ setup: proposed(), current: { proposal: proposal({ effective_month: '2026-10-01' }), last_answered: null } })
    expect(plain(note().textContent)).toContain('C’est proposé à Léa. Si c’est d’accord, à partir d’octobre : toi 714 €, Léa 357 €.')
  })

  it('dit le rattrapage que les virements proposés comprennent : le montant gonflé ne reste pas sans explication', async () => {
    const catchUp = { charge_id: '00000000-0000-4000-8000-0000000000d7', label: 'Copropriété', amount: euros(16_000) }
    await opens({ setup: proposed(), current: { proposal: proposal({ effective_month: '2027-01-01', new_shortfalls: [catchUp] }), last_answered: null } })
    expect(plain(note().textContent)).toContain(
      'C’est proposé à Léa. Si c’est d’accord, à partir de janvier : toi 714 €, Léa 357 €. En janvier, ils comprennent 160 € de rattrapage pour Copropriété.',
    )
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
    expect(within(setting('Revenus')).getByRole('button', { name: 'Revenus' })).toBeInTheDocument()
  })

  it('un refus de la règle de partage : « Léa a dit non pour le partage « Moitié-moitié ». »', async () => {
    const changes = [{ type: 'share_rule' as const, before: { rule: 'income', custom_bps: null }, after: { rule: 'half', custom_bps: null } }]
    await opens({ current: { proposal: null, last_answered: proposal({ state: 'refused', changes, new_transfers: [] }) } })
    expect(plain(note().textContent)).toBe('Léa a dit non pour le partage « Moitié-moitié ».')
  })

  it('un refus d’un partage « Autre » : les parts de chacun, la mienne d’abord, pas le nom de la règle déjà en place', async () => {
    const changes = [{ type: 'share_rule' as const, before: { rule: 'custom', custom_bps: 6_000 }, after: { rule: 'custom', custom_bps: 6_500 } }]
    await opens({ current: { proposal: null, last_answered: proposal({ state: 'refused', changes, new_transfers: [] }) } })
    expect(plain(note().textContent)).toBe('Léa a dit non pour le partage toi 65 %, Léa 35 %.')
  })

  const netflix = chargeJson(charge({ label: 'Netflix', amount: euros(1_349) }))
  it.each<[string, ProposedChange, string]>([
    [
      'une charge changée : son nom et son nouveau montant (§ 12.1)',
      { type: 'charge_changed', before: chargeJson(charge({ amount: euros(6_317) })), after: chargeJson(charge({ amount: euros(6_500) })) },
      'Léa a dit non pour la charge « Électricité » à 65 €.',
    ],
    ['une charge ajoutée', { type: 'charge_added', charge: netflix }, 'Léa a dit non pour la nouvelle charge « Netflix ».'],
    ['une charge retirée', { type: 'charge_removed', charge: netflix }, 'Léa a dit non pour retirer « Netflix ».'],
    ['un « Verser plus »', { type: 'shortfall', month: '2027-02', amount_cents: 24_000, shares: [] }, 'Léa a dit non pour les 240 € de plus de février.'],
  ])('un refus : %s', async (_case, change, said) => {
    await opens({ current: { proposal: null, last_answered: proposal({ state: 'refused', changes: [change], new_transfers: [] }) } })
    expect(plain(note().textContent)).toBe(said)
  })

  it('un refus de plusieurs changements : seulement « Léa a dit non. »', async () => {
    const changes: ProposedChange[] = [
      { type: 'charge_added', charge: netflix },
      { type: 'income', seat_id: SAM_SEAT, before_cents: 260_000, after_cents: 280_000 },
    ]
    await opens({ current: { proposal: null, last_answered: proposal({ state: 'refused', changes, new_transfers: [] }) } })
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

describe('Les avances (§ 12)', () => {
  const advance = (id: string, label: string, overrides: Parameters<typeof recurringAdvance>[0] = {}) =>
    recurringAdvance({ id: `00000000-0000-4000-8000-0000000000${id}`, label, ...overrides })
  const BY_LEA = { first_name: 'Léa', is_me: false }
  const ELECTRICITY = advance('a5', 'Électricité')
  const INTERNET = advance('a6', 'Internet', { amount: euros(3_000), version: 1 })
  const INSURANCE = advance('a7', 'Assurance habitation', { amount: euros(1_850) })
  const WATER = advance('a8', 'Eau', { amount: euros(2_500), payer: BY_LEA })
  const advancesList = () => within(setting('Avances')).getByRole('list', { name: 'Les avances répétées' })
  const show = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await within(setting('Avances')).findByRole('button', { name: 'Avances' }))
    return within(setting('Avances')).findByRole('list', { name: 'Les avances répétées' })
  }

  it('disent les charges à deux que chacun paie par une avance répétée, les siennes d’abord, au singulier pour une', async () => {
    const { container } = await opens({ recurringAdvances: [WATER, ELECTRICITY, INTERNET, INSURANCE] })
    await waitFor(() => expect(settingText('Avances')).toContain('3 charges payées par Sam, chaque mois'))
    expect(settingText('Avances')).toContain('1 charge payée par Léa, chaque mois')
    expect(settingText('Avances').indexOf('Sam')).toBeLessThan(settingText('Avances').indexOf('Léa'))
    await verifieAxe(container)
  })

  it('taisent la place qui n’en paie aucune, et nomment « L’autre » une place partie', async () => {
    const setup = posedSetup()
    const paused = { ...setup, state: 'paused' as const, places: [setup.places[0]!, partnerSeat({ display_name: null, linked: false })] }
    const gone = { first_name: null, is_me: false }
    await opens({ setup: paused, recurringAdvances: [advance('a8', 'Eau', { payer: gone }), advance('a9', 'Internet', { payer: gone })] })
    await waitFor(() => expect(settingText('Avances')).toContain('2 charges payées par L’autre, chaque mois'))
    expect(settingText('Avances')).not.toContain('Sam')
  })

  it('la lecture en panne le dit, et « Réessayer » relit', async () => {
    fakeSettings(serveur, { recurringAdvances: [ELECTRICITY] })
    serveur.use(http.get(`${API}/budget/settings`, () => problem(503, 'indisponible'), { once: true }))
    const user = userEvent.setup()
    mount({ at: '/budget/reglages' })
    const advances = await screen.findByRole('listitem', { name: 'Avances' }, { timeout: 4000 })
    expect(await within(advances).findByText('Je n’arrive pas à relire les avances.')).toBeInTheDocument()
    await user.click(within(advances).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(settingText('Avances')).toContain('1 charge payée par Sam, chaque mois'))
    expect(setting('Avances')).toHaveFocus()
  })

  it('s’ouvrent sur chaque avance répétée, de l’un ou de l’autre ; seul son payeur peut l’arrêter', async () => {
    const { user, container } = await opens({ recurringAdvances: [ELECTRICITY, WATER] })
    const list = await show(user)
    expect(within(list).getAllByRole('listitem').map((item) => plain(item.firstElementChild?.textContent ?? null))).toEqual([
      'Électricité : 60 € chaque mois, avancés par toi',
      'Eau : 25 € chaque mois, avancés par Léa',
    ])
    expect(within(list).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Arrêter l’avance «\u00a0Électricité\u00a0»'])
    expect(within(setting('Avances')).getByRole('button', { name: 'Avances' })).toHaveAttribute('aria-expanded', 'true')
    await verifieAxe(container)
  })

  it('en arrête une sous la version lue, une seule fois : elle part de la liste et du compte, le focus va à la ligne', async () => {
    const { api, user } = await opens({ recurringAdvances: [ELECTRICITY, INTERNET] })
    const stop = within(await show(user)).getByRole('button', { name: 'Arrêter l’avance «\u00a0Internet\u00a0»' })
    await user.dblClick(stop)
    await waitFor(() => expect(settingText('Avances')).toContain('1 charge payée par Sam, chaque mois'))
    expect(within(advancesList()).getAllByRole('listitem')).toHaveLength(1)
    expect(setting('Avances')).toHaveFocus()
    expect(api.sent).toEqual([{ method: 'PATCH', path: `/budget/advances/${INTERNET.id}`, ifMatch: '"v1"', key: KEY, body: { recurring: false } }])
  })

  it('changée depuis sa lecture, l’API la refuse : la liste est relue, rien n’est rejoué ; « Arrêter » repart sur la version relue, sous une clé neuve', async () => {
    const { api, user } = await opens({ recurringAdvances: [ELECTRICITY, INTERNET] })
    const list = await show(user)
    api.recurringAdvances = [ELECTRICITY, { ...INTERNET, version: 2, amount: euros(3_500) }]
    await user.click(within(list).getByRole('button', { name: 'Arrêter l’avance «\u00a0Internet\u00a0»' }))
    await waitFor(() => expect(within(advancesList()).getByText(/Internet/)).toHaveTextContent(/35/))
    expect(api.sent).toHaveLength(1)
    expect(within(setting('Avances')).queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument()

    await user.click(within(advancesList()).getByRole('button', { name: 'Arrêter l’avance «\u00a0Internet\u00a0»' }))
    await waitFor(() => expect(settingText('Avances')).toContain('1 charge payée par Sam, chaque mois'))
    expect(api.sent.map(({ ifMatch }) => ifMatch)).toEqual(['"v1"', '"v2"'])
    expect(api.sent[1]!.key).not.toBe(api.sent[0]!.key)
  })

  it('retouchée après un refus passager, elle repart sous la même clé', async () => {
    const { api, user } = await opens({ recurringAdvances: [ELECTRICITY, INTERNET] })
    let refusedKey: string | null = null
    serveur.use(
      http.patch(
        `${API}/budget/advances/:id`,
        ({ request }) => {
          refusedKey = request.headers.get('Idempotency-Key')
          return problem(429, 'trop_de_demandes')
        },
        { once: true },
      ),
    )
    const stop = within(await show(user)).getByRole('button', { name: 'Arrêter l’avance «\u00a0Internet\u00a0»' })
    await user.click(stop)
    await within(setting('Avances')).findByRole('button', { name: 'Réessayer' })
    await user.click(stop)
    await waitFor(() => expect(settingText('Avances')).toContain('1 charge payée par Sam, chaque mois'))
    expect(refusedKey).toEqual(KEY)
    expect(api.sent.map(({ key }) => key)).toEqual([refusedKey])
  })

  it('sans réponse, même reprise, relit la liste : l’avance n’y est plus, elle est donc arrêtée', async () => {
    const { api, user } = await opens({ recurringAdvances: [ELECTRICITY, INTERNET] })
    let lost = 0
    serveur.use(
      http.patch(`${API}/budget/advances/:id`, () => {
        lost += 1
        if (lost === 1) api.recurringAdvances = [ELECTRICITY]
        return HttpResponse.error()
      }),
    )
    await user.click(within(await show(user)).getByRole('button', { name: 'Arrêter l’avance «\u00a0Internet\u00a0»' }))
    await waitFor(() => expect(settingText('Avances')).toContain('1 charge payée par Sam, chaque mois'))
    expect(plain(setting('Avances').textContent)).not.toContain('Pas sûr')
    expect(lost).toBe(3)
  })

  it('sans réponse, sa série recopiée entre-temps sous un autre identifiant : rien ne dit qu’elle est arrêtée', async () => {
    const { api, user } = await opens({ recurringAdvances: [ELECTRICITY, INTERNET] })
    serveur.use(
      http.patch(`${API}/budget/advances/:id`, () => {
        // Le mois suivant se prépare pendant l'envoi perdu : la série continue sous une copie neuve.
        api.recurringAdvances = [ELECTRICITY, advance('b6', 'Internet', { amount: euros(3_000) })]
        return HttpResponse.error()
      }),
    )
    await user.click(within(await show(user)).getByRole('button', { name: 'Arrêter l’avance «\u00a0Internet\u00a0»' }))
    expect(await within(setting('Avances')).findByText('Pas sûr que ce soit noté.', {}, { timeout: 8000 })).toBeInTheDocument()
    expect(settingText('Avances')).toContain('2 charges payées par Sam, chaque mois')
  }, 12_000)

  it('trop de demandes : rien ne change, et « Réessayer » rejoue la même clé', async () => {
    const { api, user } = await opens({ recurringAdvances: [ELECTRICITY, INTERNET] })
    let refusedKey: string | null = null
    serveur.use(
      http.patch(
        `${API}/budget/advances/:id`,
        ({ request }) => {
          refusedKey = request.headers.get('Idempotency-Key')
          return problem(429, 'trop_de_demandes')
        },
        { once: true },
      ),
    )
    await user.click(within(await show(user)).getByRole('button', { name: 'Arrêter l’avance «\u00a0Internet\u00a0»' }))
    await user.click(await within(setting('Avances')).findByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(settingText('Avances')).toContain('1 charge payée par Sam, chaque mois'))
    expect(refusedKey).toEqual(KEY)
    expect(api.sent).toEqual([{ method: 'PATCH', path: `/budget/advances/${INTERNET.id}`, ifMatch: '"v1"', key: refusedKey, body: { recurring: false } }])
  })

  it('la dernière arrêtée, la ligne se referme et le dit', async () => {
    const { user } = await opens({ recurringAdvances: [ELECTRICITY] })
    await user.click(within(await show(user)).getByRole('button', { name: 'Arrêter l’avance «\u00a0Électricité\u00a0»' }))
    await waitFor(() => expect(settingText('Avances')).toContain('Aucune charge payée par avance chaque mois.'))
    expect(setting('Avances')).toHaveFocus()
    expect(within(setting('Avances')).queryByRole('list')).not.toBeInTheDocument()
    expect(within(setting('Avances')).queryByRole('button')).not.toBeInTheDocument()
  })

  it('la liste illisible le dit, et « Réessayer » la relit', async () => {
    fakeSettings(serveur, { recurringAdvances: [ELECTRICITY] })
    serveur.use(http.get(`${API}/budget/advances`, () => problem(503, 'indisponible'), { once: true }))
    const user = userEvent.setup()
    mount({ at: '/budget/reglages' })
    await user.click(await within(await screen.findByRole('listitem', { name: 'Avances' }, { timeout: 4000 })).findByRole('button', { name: 'Avances' }))
    await user.click(await within(setting('Avances')).findByRole('button', { name: 'Réessayer' }, { timeout: 4000 }))
    expect(await within(setting('Avances')).findByRole('list', { name: 'Les avances répétées' })).toBeInTheDocument()
    expect(setting('Avances')).toHaveFocus()
  })
})

describe('Le budget en pause (§ 11.5)', () => {
  it('après le départ de Léa : ni son refus, ni rien à poser à un seul, et ses charges perso se changent encore', async () => {
    const setup = posedSetup()
    const paused = { ...setup, state: 'paused' as const, places: [setup.places[0]!, partnerSeat({ display_name: null, linked: false, income: null })] }
    const { container } = await opens({ setup: paused, current: { proposal: null, last_answered: proposal({ state: 'refused', answered_at: '2026-11-13T10:00:00Z', new_transfers: [] }) } })
    expect(bubbleText()).toBe('Le budget est en pause. Il reprend quand vous serez deux.')
    noNote()
    for (const name of ['Le reste du mois', 'Partage', 'Revenus', 'Charges à deux']) {
      await waitFor(() => expect(settingText(name)).toContain('En pause, jusqu’à ce que vous soyez deux.'))
      expect(within(setting(name)).queryByRole('button')).not.toBeInTheDocument()
    }
    expect(settingText('Partage')).not.toContain('%')
    expect(within(setting('Charges perso')).getByRole('button', { name: 'Charges perso' })).toBeInTheDocument()
    await verifieAxe(container)
  })
})

describe('Le partage', () => {
  const change = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(within(setting('Partage')).getByRole('button', { name: 'Partage' }))
    return within(setting('Partage')).getByRole('group', { name: 'Comment partager\u202f?' })
  }
  const confirm = (user: ReturnType<typeof userEvent.setup>) => user.click(within(setting('Partage')).getByRole('button', { name: 'C’est bon' }))
  const parts = () => plain(within(setting('Partage')).getByRole('list', { name: 'Les parts' }).textContent)

  it('dit la règle, chaque part en pour cent du compte joint, la sienne d’abord ; « Autre » aussi, avec les parts posées', async () => {
    const { unmount } = await opens({ setup: posedSetup({ share_rule: 'half' }) })
    await waitFor(() => expect(settingText('Partage')).toContain('Moitié-moitié : Sam 50 %, Léa 50 %'))
    unmount()
    await opens({ setup: posedSetup({ share_rule: 'custom' }), customBps: 6300 })
    await waitFor(() => expect(settingText('Partage')).toContain('Autre : Sam 63 %, Léa 37 %'))
  })

  it('« Autre » s’ouvre sur les parts posées : un « C’est bon » sans rien toucher n’envoie rien', async () => {
    const { api, user } = await opens({ setup: posedSetup({ share_rule: 'custom' }), customBps: 6300 })
    expect(within(await change(user)).getByRole('radio', { name: 'Autre' })).toBeChecked()
    expect(within(setting('Partage')).getByLabelText('Ta part')).toHaveValue('63')
    expect(within(setting('Partage')).getByLabelText('La part de Léa')).toHaveValue('37')
    await waitFor(() => expect(parts()).toContain('Sam verse 675 €'))
    await confirm(user)
    await waitFor(() => expect(within(setting('Partage')).getByRole('button', { name: 'Partage' })).toHaveFocus())
    expect(shareWrites(api)).toEqual([])
  })

  it('« Autre » ne s’ouvre pas sans la part posée : la lecture en panne le dit, et « Réessayer » relit', async () => {
    fakeSettings(serveur, { setup: posedSetup({ share_rule: 'custom' }), customBps: 6300 })
    serveur.use(http.get(`${API}/budget/settings`, () => problem(503, 'indisponible'), { once: true }))
    const user = userEvent.setup()
    mount({ at: '/budget/reglages' })
    await screen.findByRole('list', { name: 'Les réglages' }, { timeout: 4000 })
    await user.click(within(setting('Partage')).getByRole('button', { name: 'Partage' }))
    expect(await within(setting('Partage')).findByText('Je n’arrive pas à relire les parts.')).toBeInTheDocument()
    expect(within(setting('Partage')).queryByRole('slider')).not.toBeInTheDocument()
    await user.click(within(setting('Partage')).getByRole('button', { name: 'Réessayer' }))
    expect(await within(setting('Partage')).findByLabelText('Ta part')).toHaveValue('63')
  })

  it('« Autre » posé hors du pour cent entier garde sa part tant qu’on ne touche pas aux curseurs', async () => {
    const { api, user } = await opens({ setup: posedSetup({ share_rule: 'custom' }), customBps: 6350 })
    await change(user)
    expect(within(setting('Partage')).getByLabelText('Ta part')).toHaveValue('64')
    await waitFor(() => expect(parts()).toContain('Sam verse'))
    await confirm(user)
    await waitFor(() => expect(within(setting('Partage')).getByRole('button', { name: 'Partage' })).toHaveFocus())
    expect(shareWrites(api)).toEqual([])
  })

  it('se change en proposition : la règle part à la version lue, puis l’écran dit les nouveaux virements et attend Léa', async () => {
    const { api, user, container } = await opens()
    const rules = await change(user)
    expect(within(rules).getByRole('radio', { name: 'Selon les revenus' })).toBeChecked()
    await user.click(within(rules).getByRole('radio', { name: 'Moitié-moitié' }))
    await waitFor(() => expect(parts()).toContain('Sam verse 535 €'))
    await verifieAxe(container)
    await confirm(user)
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa. Si c’est d’accord, à partir de décembre : toi 535 €, Léa 535 €.'))
    expect(shareWrites(api)).toEqual([{ method: 'PUT', path: '/budget/share', ifMatch: '"v7"', key: null, body: { rule: 'half' } }])
    expect(settingText('Partage')).toContain('En attente de Léa')
    expect(within(setting('Partage')).queryByRole('button', { name: 'Partage' })).not.toBeInTheDocument()
    // Son bouton parti avec la proposition, le focus va à la ligne qui dit qu'elle attend (§ 18).
    await waitFor(() => expect(setting('Partage')).toHaveFocus())
  })

  it('la proposition relue avant le plan : de « C’est bon » à la ligne qui attend Léa, le focus ne tombe jamais sur la page', async () => {
    const { user } = await opens()
    await user.click(within(await change(user)).getByRole('radio', { name: 'Moitié-moitié' }))
    await waitFor(() => expect(parts()).toContain('Sam verse 535 €'))
    let answerSetup = () => {}
    const setupHeld = new Promise<void>((resolve) => {
      answerSetup = resolve
    })
    serveur.use(http.get(`${API}/budget/setup`, () => setupHeld))
    const dropped: string[] = []
    const watch = new MutationObserver(() => {
      if (document.activeElement === document.body) dropped.push(plain(setting('Partage').textContent))
    })
    watch.observe(setting('Partage'), { childList: true, subtree: true, characterData: true })
    await confirm(user)
    await waitFor(() => expect(settingText('Partage')).toContain('En attente de Léa'))
    answerSetup()
    await waitFor(() => expect(settingText('Partage')).toContain('Moitié-moitié : Sam 50 %'))
    watch.disconnect()
    expect(dropped).toEqual([])
    expect(setting('Partage')).toHaveFocus()
  })

  it('« Autre » part avec la part de la première place, en points de base', async () => {
    const { api, user } = await opens()
    await user.click(within(await change(user)).getByRole('radio', { name: 'Autre' }))
    fireEvent.change(within(setting('Partage')).getByLabelText('Ta part'), { target: { value: '60' } })
    await waitFor(() => expect(parts()).toContain('Sam verse 642 €'))
    await confirm(user)
    await waitFor(() => expect(shareWrites(api)).toEqual([expect.objectContaining({ body: { rule: 'custom', custom_bps: 6000 } })]))
  })

  it('« Autre » qui fait verser plus que son salaire : Popote le dit, comme à la pose, sans retenir « C’est bon »', async () => {
    const setup = posedSetup()
    const { api, user } = await opens({ setup: { ...setup, places: [{ ...setup.places[0]!, income: euros(100_000) }, setup.places[1]!] } })
    await user.click(within(await change(user)).getByRole('radio', { name: 'Autre' }))
    // La ligne d'écriture se tait tant que rien ne part : ce qui s'annonce, c'est la phrase de Popote.
    const warning = () => plain(within(setting('Partage')).getAllByRole('status').map((region) => region.textContent).join(''))
    fireEvent.change(within(setting('Partage')).getByLabelText('Ta part'), { target: { value: '100' } })
    await waitFor(() => expect(warning()).toMatch(/^Plus que ton salaire\. Tu y laisserais \d+ %\. C’est voulu \?$/))
    fireEvent.change(within(setting('Partage')).getByLabelText('Ta part'), { target: { value: '50' } })
    await waitFor(() => expect(warning()).toBe(''))
    fireEvent.change(within(setting('Partage')).getByLabelText('Ta part'), { target: { value: '100' } })
    await waitFor(() => expect(warning()).toContain('Plus que ton salaire.'))
    await confirm(user)
    await waitFor(() => expect(shareWrites(api)).toEqual([expect.objectContaining({ body: { rule: 'custom', custom_bps: 10000 } })]))
  })

  it('n’envoie rien quand la règle ne change pas, et « Annuler » rend la ligne, le focus sur elle', async () => {
    const { api, user } = await opens()
    await change(user)
    await waitFor(() => expect(parts()).toContain('Sam verse 696 €'))
    await confirm(user)
    await waitFor(() => expect(within(setting('Partage')).getByRole('button', { name: 'Partage' })).toHaveFocus())
    await user.click(within(await change(user)).getByRole('radio', { name: 'Moitié-moitié' }))
    await user.click(within(setting('Partage')).getByRole('button', { name: 'Annuler' }))
    expect(within(setting('Partage')).getByRole('button', { name: 'Partage' })).toHaveFocus()
    expect(settingText('Partage')).toContain('Selon les revenus : Sam 65 %, Léa 35 %')
    expect(shareWrites(api)).toEqual([])
  })

  it('vaut accord d’office quand l’autre n’a encore rien accepté : la nouvelle règle se lit tout de suite', async () => {
    const setup = posedSetup()
    const { user } = await opens({ setup: { ...setup, places: [setup.places[0]!, partnerSeat({ income: euros(140_000), linked: false })] } })
    await user.click(within(await change(user)).getByRole('radio', { name: 'Moitié-moitié' }))
    await waitFor(() => expect(parts()).toContain('Sam verse 535 €'))
    await confirm(user)
    await waitFor(() => expect(settingText('Partage')).toContain('Moitié-moitié : Sam 50 %, Léa 50 %'))
    noNote()
  })

  it('une règle proposée se dit proposée, et laisse les revenus tels quels', async () => {
    const change: ProposedChange = { type: 'share_rule', before: { rule: 'income', custom_bps: null }, after: { rule: 'half', custom_bps: null } }
    await opens({ setup: posedSetup({ share_rule: 'half' }), current: { proposal: proposal({ changes: [change] }), last_answered: null } })
    await waitFor(() => expect(settingText('Partage')).toContain('Proposé : Moitié-moitié : Sam 50 %, Léa 50 %'))
    expect(settingText('Revenus')).toContain('2 600 € et 1 400 € nets par mois')
    expect(settingText('Revenus')).not.toContain('Proposé')
  })

  it('attend tant qu’une proposition est ouverte', async () => {
    await opens({ current: { proposal: proposal(), last_answered: null } })
    expect(settingText('Partage')).toContain('En attente de Léa')
    expect(within(setting('Partage')).queryByRole('button', { name: 'Partage' })).not.toBeInTheDocument()
  })

  it('sans réponse, relit le plan : la règle y est, à une version plus récente, c’est donc proposé, sans second envoi', async () => {
    const { api, user } = await opens()
    let lost = true
    serveur.use(
      http.put(`${API}/budget/share`, async ({ request }) => {
        if (!lost) return
        lost = false
        // L'API a noté la règle, puis la réponse s'est perdue en route.
        await fetch(request.url, { method: 'PUT', headers: request.headers, body: await request.text() })
        return HttpResponse.error()
      }),
    )
    await user.click(within(await change(user)).getByRole('radio', { name: 'Moitié-moitié' }))
    await waitFor(() => expect(parts()).toContain('Sam verse 535 €'))
    await confirm(user)
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa.'))
    expect(shareWrites(api)).toHaveLength(1)
    expect(plain(setting('Partage').textContent)).not.toContain('Pas sûr')
  })

  it('« Autre » déjà posé, sans réponse : la même règle à la même version n’est pas la sienne, « Pas sûr que ce soit noté. »', async () => {
    const { api, user } = await opens({ setup: posedSetup({ share_rule: 'custom' }) })
    serveur.use(http.put(`${API}/budget/share`, () => HttpResponse.error(), { once: true }))
    await change(user)
    await waitFor(() => expect(parts()).toContain('Sam verse 535 €'))
    await confirm(user)
    expect(await within(setting('Partage')).findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    expect(shareWrites(api)).toEqual([])
  })

  it('sans réponse et absente du plan relu : « Pas sûr que ce soit noté. », puis « Réessayer » repart à la version relue', async () => {
    const { api, user } = await opens()
    serveur.use(http.put(`${API}/budget/share`, () => HttpResponse.error(), { once: true }))
    await user.click(within(await change(user)).getByRole('radio', { name: 'Moitié-moitié' }))
    await waitFor(() => expect(parts()).toContain('Sam verse 535 €'))
    await confirm(user)
    expect(await within(setting('Partage')).findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    await user.click(within(setting('Partage')).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa.'))
    expect(shareWrites(api)).toEqual([expect.objectContaining({ ifMatch: '"v7"', body: { rule: 'half' } })])
  })
})

describe('Le reste du mois', () => {
  const leftover = () => setting('Le reste du mois')
  const choices = () => within(leftover()).getByRole('group', { name: 'Chaque mois, le reste' })
  const leftoverWrites = (api: { sent: { path: string; key: string | null }[] }) => api.sent.filter((sent) => sent.path === '/budget/settings/leftover-rule-proposals')
  const mine = { id: RULE_PROPOSAL, rule: 'cushion' as const, proposer: { first_name: 'Sam', is_me: true } }
  const theirsRule = { id: RULE_PROPOSAL, rule: 'deduct' as const, proposer: { first_name: 'Léa', is_me: false } }

  async function choose(user: ReturnType<typeof userEvent.setup>, answer: string) {
    await user.click(await within(leftover()).findByRole('button', { name: 'Le reste du mois' }))
    await user.click(within(choices()).getByRole('radio', { name: answer }))
  }
  // Le reste du budget se relit derrière une écriture, et peut traîner (au banc, des secondes) : la ligne n'attend que le reste du mois.
  const restOfBudgetHangs = () => serveur.use(http.get(`${API}/budget/proposals/current`, () => delay('infinite')))

  it('dit la règle du foyer : la question chaque mois, ou ce qui se fait toujours', async () => {
    for (const [rule, said] of [
      ['cushion', 'Toujours : le garder en coussin.'],
      ['take', 'Toujours : le reprendre.'],
      ['deduct', 'Toujours : le déduire.'],
    ] as const) {
      const { unmount } = await opens({ leftover: currentLeftover({ rule }) })
      await waitFor(() => expect(settingText('Le reste du mois')).toContain(said))
      unmount()
    }
  })

  it('se change en proposition à l’autre, avec une clé : l’écran dit ce qui est proposé, à partir du point suivant', async () => {
    const { api, user, container } = await opens()
    await user.click(await within(leftover()).findByRole('button', { name: 'Le reste du mois' }))
    expect(within(choices()).getAllByRole('radio').map((radio) => radio.closest('label')?.textContent)).toEqual([
      'Le reprendre',
      'Le garder en coussin',
      'Le déduire',
      'On nous le demande',
    ])
    expect(within(choices()).getByRole('radio', { name: 'On nous le demande' })).toBeChecked()
    expect(within(choices()).getByRole('radio', { name: 'On nous le demande' })).toHaveFocus()
    await verifieAxe(container)
    await user.click(within(choices()).getByRole('radio', { name: 'Le garder en coussin' }))
    await user.click(within(leftover()).getByRole('button', { name: 'Proposer' }))
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('C’est proposé à Léa. À partir du prochain point : « Le garder en coussin ».'))
    expect(leftoverWrites(api)).toEqual([{ method: 'POST', path: '/budget/settings/leftover-rule-proposals', ifMatch: null, key: KEY, body: { rule: 'cushion' } }])
    expect(settingText('Le reste du mois')).toContain('On vous le demande chaque mois.')
    expect(within(leftover()).queryByRole('button', { name: 'Le reste du mois' })).not.toBeInTheDocument()
    expect(leftover()).toHaveFocus()
    await verifieAxe(container)
  })

  it('« Proposer » rend le focus à la ligne dès que le reste du mois est relu, sans attendre le reste du budget', async () => {
    const { user } = await opens()
    await choose(user, 'Le garder en coussin')
    restOfBudgetHangs()
    await user.click(within(leftover()).getByRole('button', { name: 'Proposer' }))
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('C’est proposé à Léa.'))
    await waitFor(() => expect(leftover()).toHaveFocus())
  })

  it('n’envoie qu’une fois sur un double appui', async () => {
    const { api, user } = await opens()
    await choose(user, 'Le déduire')
    await user.dblClick(within(leftover()).getByRole('button', { name: 'Proposer' }))
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('C’est proposé à Léa.'))
    expect(leftoverWrites(api)).toHaveLength(1)
  })

  it('n’envoie rien quand la règle ne change pas, et « Annuler » rend la ligne, le focus sur elle', async () => {
    const { api, user } = await opens({ leftover: currentLeftover({ rule: 'take' }) })
    await choose(user, 'Le reprendre')
    await user.click(within(leftover()).getByRole('button', { name: 'Proposer' }))
    expect(within(leftover()).getByRole('button', { name: 'Le reste du mois' })).toHaveFocus()
    await choose(user, 'Le déduire')
    await user.click(within(leftover()).getByRole('button', { name: 'Annuler' }))
    expect(within(leftover()).getByRole('button', { name: 'Le reste du mois' })).toHaveFocus()
    expect(settingText('Le reste du mois')).toContain('Toujours : le reprendre.')
    expect(api.sent).toEqual([])
  })

  it('« Retirer ma proposition » la retire, avec une clé ; la règle se change à nouveau', async () => {
    const { api, user } = await opens({ leftover: currentLeftover({ rule_proposal: mine }) })
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('C’est proposé à Léa. À partir du prochain point : « Le garder en coussin ».'))
    await user.click(within(leftover()).getByRole('button', { name: 'Retirer ma proposition' }))
    expect(await within(leftover()).findByRole('button', { name: 'Le reste du mois' })).toBeInTheDocument()
    expect(api.sent).toEqual([{ method: 'POST', path: `/budget/proposals/${RULE_PROPOSAL}/withdrawals`, ifMatch: null, key: KEY, body: null }])
    expect(settingText('Le reste du mois')).not.toContain('C’est proposé')
    expect(leftover()).toHaveFocus()
  })

  it('« Retirer ma proposition » rend le focus à la ligne dès que le reste du mois est relu, sans attendre le reste du budget', async () => {
    const { user } = await opens({ leftover: currentLeftover({ rule_proposal: mine }) })
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('C’est proposé à Léa.'))
    restOfBudgetHangs()
    await user.click(within(leftover()).getByRole('button', { name: 'Retirer ma proposition' }))
    expect(await within(leftover()).findByRole('button', { name: 'Le reste du mois' })).toBeInTheDocument()
    await waitFor(() => expect(leftover()).toHaveFocus())
  })

  it('le « non » de Léa à ma proposition : la ligne le dit, et la règle se change à nouveau', async () => {
    const { container } = await opens({ leftover: currentLeftover({ rule_refusal: { id: RULE_PROPOSAL, rule: 'cushion' } }) })
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('Léa a dit non pour le reste « Le garder en coussin ».'))
    expect(settingText('Le reste du mois')).toContain('On vous le demande chaque mois.')
    expect(within(leftover()).getByRole('button', { name: 'Le reste du mois' })).toBeInTheDocument()
    await verifieAxe(container)
  })

  it('celle de Léa : l’écran la dit et mène à l’écran Budget pour répondre ; la règle ne se change pas', async () => {
    const { container } = await opens({ leftover: currentLeftover({ rule_proposal: theirsRule }) })
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('Léa propose « Le déduire ».'))
    expect(within(leftover()).getByRole('link', { name: 'Voir' })).toHaveAttribute('href', '/budget')
    expect(within(leftover()).queryByRole('button', { name: 'Le reste du mois' })).not.toBeInTheDocument()
    expect(within(leftover()).queryByRole('button', { name: 'Retirer ma proposition' })).not.toBeInTheDocument()
    await verifieAxe(container)
  })

  it('attend tant que le reste d’un mois attend une réponse, la sienne ou celle de l’autre ; une proposition de budget ne la bloque pas', async () => {
    const { unmount } = await opens({ leftover: currentLeftover({ leftover: leftoverQuestion() }) })
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('En attente de Léa'))
    expect(within(leftover()).queryByRole('button', { name: 'Le reste du mois' })).not.toBeInTheDocument()
    unmount()
    const again = await opens({ leftover: currentLeftover({ leftover: leftoverQuestion({ proposer: { first_name: 'Léa', is_me: false } }) }) })
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('En attente de ta réponse'))
    again.unmount()
    await opens({ current: { proposal: proposal(), last_answered: null }, leftover: currentLeftover({ leftover: leftoverQuestion({ state: 'to_decide', proposal_id: null, proposer: null }) }) })
    expect(await within(leftover()).findByRole('button', { name: 'Le reste du mois' })).toBeInTheDocument()
  })

  it('une proposition relue pendant le choix le referme pour de bon : retirée ensuite, la ligne s’ouvre à nouveau', async () => {
    const { api, user } = await opens({ labelRules: [labelRule(), labelRule({ id: '00000000-0000-4000-8000-0000000000f2', pattern: 'gaz' })] })
    await choose(user, 'Le déduire')
    const learned = () => setting('Ce que j’ai retenu')
    await user.click(within(learned()).getByRole('button', { name: 'Ce que j’ai retenu' }))
    // Retirer un libellé relit tout le budget, le reste du mois compris.
    api.leftover = currentLeftover({ rule_proposal: theirsRule })
    await user.click(within(learned()).getByRole('button', { name: 'Retirer «\u202fedf\u202f»' }))
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('Léa propose « Le déduire ».'))
    api.leftover = currentLeftover()
    await user.click(within(learned()).getByRole('button', { name: 'Retirer «\u202fgaz\u202f»' }))
    expect(await within(leftover()).findByRole('button', { name: 'Le reste du mois' })).toBeInTheDocument()
    expect(within(leftover()).queryByRole('group')).not.toBeInTheDocument()
    expect(leftoverWrites(api)).toEqual([])
  })

  it('Léa a proposé entre-temps : « Pas noté. », l’écran relit et dit sa proposition', async () => {
    const { api, user } = await opens()
    await choose(user, 'Le garder en coussin')
    api.leftover = currentLeftover({ rule_proposal: theirsRule })
    await user.click(within(leftover()).getByRole('button', { name: 'Proposer' }))
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('Léa propose « Le déduire ».'))
    expect(within(leftover()).getByRole('status')).toHaveTextContent('Pas noté.')
    expect(within(leftover()).queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument()
    expect(leftoverWrites(api)).toHaveLength(1)
  })

  it('sans réponse, même reprise, relit le reste : la proposition y est, c’est donc proposé, sans autre envoi', async () => {
    const { api, user } = await opens()
    const keys: (string | null)[] = []
    // La proposition est notée, mais aucune réponse ne revient, ni au premier envoi ni à ses reprises.
    serveur.use(
      http.post(`${API}/budget/settings/leftover-rule-proposals`, ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'))
        api.leftover = currentLeftover({ rule_proposal: { ...mine, rule: 'take' } })
        return HttpResponse.error()
      }),
    )
    await choose(user, 'Le reprendre')
    await user.click(within(leftover()).getByRole('button', { name: 'Proposer' }))
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('C’est proposé à Léa. À partir du prochain point : « Le reprendre ».'))
    expect(keys).toEqual([KEY, keys[0], keys[0]])
    expect(within(leftover()).queryByText('Pas sûr que ce soit noté.')).not.toBeInTheDocument()
  })

  it('sans réponse et absente du reste relu : « Pas sûr que ce soit noté. », puis « Réessayer » renvoie la même clé', async () => {
    const { api, user } = await opens()
    const lost: (string | null)[] = []
    serveur.use(
      http.post(`${API}/budget/settings/leftover-rule-proposals`, ({ request }) => {
        if (lost.length === 3) return
        lost.push(request.headers.get('Idempotency-Key'))
        return HttpResponse.error()
      }),
    )
    await choose(user, 'Le garder en coussin')
    await user.click(within(leftover()).getByRole('button', { name: 'Proposer' }))
    expect(await within(leftover()).findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    await user.click(within(leftover()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('C’est proposé à Léa.'))
    expect(leftoverWrites(api).map((sent) => sent.key)).toEqual([lost[0]])
  })

  it('la lecture en panne le dit, et « Réessayer » relit', async () => {
    fakeSettings(serveur)
    serveur.use(http.get(`${API}/budget/leftovers/current`, () => problem(503, 'indisponible'), { once: true }))
    const user = userEvent.setup()
    mount({ at: '/budget/reglages' })
    expect(await within(await screen.findByRole('listitem', { name: 'Le reste du mois' }, { timeout: 4000 })).findByText('Je n’arrive pas à relire le reste du mois.')).toBeInTheDocument()
    await user.click(within(leftover()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(settingText('Le reste du mois')).toContain('On vous le demande chaque mois.'))
    expect(leftover()).toHaveFocus()
  })
})

describe('Ce que j’ai retenu', () => {
  const RULES = [
    labelRule(),
    labelRule({ id: '00000000-0000-4000-8000-0000000000f2', pattern: 'vir sam', target: { kind: 'transfer', charge_id: null, charge_label: null, seat_id: SAM_SEAT, seat_name: 'Sam' } }),
    labelRule({ id: '00000000-0000-4000-8000-0000000000f3', pattern: 'carrefour', target: { kind: 'post', charge_id: null, charge_label: 'Courses', seat_id: null, seat_name: null } }),
    labelRule({ id: '00000000-0000-4000-8000-0000000000f4', pattern: 'rembt lea', target: { kind: 'advance_refund', charge_id: null, charge_label: null, seat_id: null, seat_name: null } }),
    labelRule({ id: '00000000-0000-4000-8000-0000000000f5', pattern: 'fnac', target: { kind: 'not_shared', charge_id: null, charge_label: null, seat_id: null, seat_name: null } }),
    labelRule({ id: '00000000-0000-4000-8000-0000000000f6', pattern: 'divers', target: { kind: 'other', charge_id: null, charge_label: null, seat_id: null, seat_name: null } }),
    labelRule({ id: '00000000-0000-4000-8000-0000000000f7', pattern: 'pharmacie', target: { kind: 'unplanned', charge_id: null, charge_label: null, seat_id: null, seat_name: null } }),
  ]
  const learned = () => within(setting('Ce que j’ai retenu')).getByRole('list', { name: 'Les libellés appris' })
  const show = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await within(setting('Ce que j’ai retenu')).findByRole('button', { name: 'Ce que j’ai retenu' }))
    return learned()
  }

  it('compte les libellés appris : aucun, un, plusieurs', async () => {
    const { unmount } = await opens()
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('Aucun libellé appris.'))
    expect(within(setting('Ce que j’ai retenu')).queryByRole('button', { name: 'Ce que j’ai retenu' })).not.toBeInTheDocument()
    unmount()
    const once = await opens({ labelRules: RULES.slice(0, 1) })
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('1 libellé appris'))
    once.unmount()
    await opens({ labelRules: RULES })
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('7 libellés appris'))
  })

  it('les montre, chacun avec ce qu’il range', async () => {
    const { user, container } = await opens({ labelRules: RULES })
    const list = await show(user)
    expect(within(list).getAllByRole('listitem').map((item) => plain(item.firstElementChild?.textContent ?? null))).toEqual([
      '« edf » : Électricité',
      '« vir sam » : Virement de Sam',
      '« carrefour » : Courses',
      '« rembt lea » : Remboursement d’avance',
      '« fnac » : Pas à deux',
      '« divers » : Autre',
      '« pharmacie » : Pas prévu',
    ])
    expect(within(setting('Ce que j’ai retenu')).getByRole('button', { name: 'Ce que j’ai retenu' })).toHaveAttribute('aria-expanded', 'true')
    await verifieAxe(container)
  })

  it('en retire un : il part de la liste et du compte, et le focus va à la ligne, qui dit le compte', async () => {
    const { api, user } = await opens({ labelRules: RULES.slice(0, 2) })
    await user.click(within(await show(user)).getByRole('button', { name: 'Retirer «\u202fedf\u202f»' }))
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('1 libellé appris'))
    expect(within(learned()).getAllByRole('listitem')).toHaveLength(1)
    expect(setting('Ce que j’ai retenu')).toHaveFocus()
    expect(api.sent).toEqual([{ method: 'DELETE', path: `/budget/label-rules/${RULES[0]!.id}`, ifMatch: null, key: null, body: null }])
  })

  it('une règle déjà retirée ailleurs l’est pour de bon : rien ne s’affiche en erreur, la liste est relue', async () => {
    const { api, user } = await opens({ labelRules: RULES.slice(0, 2) })
    const list = await show(user)
    api.labelRules = RULES.slice(1, 2)
    await user.click(within(list).getByRole('button', { name: 'Retirer «\u202fedf\u202f»' }))
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('1 libellé appris'))
    expect(plain(setting('Ce que j’ai retenu').textContent)).not.toContain('Pas noté.')
  })

  it('sans réponse, même reprise, relit la liste : la règle n’y est plus, c’est donc retiré', async () => {
    const { api, user } = await opens({ labelRules: RULES.slice(0, 2) })
    // Le premier envoi retire la règle, puis lui et ses deux reprises automatiques perdent leur réponse en route.
    let lost = 0
    serveur.use(
      http.delete(`${API}/budget/label-rules/:id`, () => {
        if (lost === 3) return
        lost += 1
        if (lost === 1) api.labelRules = api.labelRules.filter((rule) => rule.pattern !== 'edf')
        return HttpResponse.error()
      }),
    )
    await user.click(within(await show(user)).getByRole('button', { name: 'Retirer «\u202fedf\u202f»' }))
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('1 libellé appris'))
    expect(plain(setting('Ce que j’ai retenu').textContent)).not.toContain('Pas sûr')
    expect(api.labelRules.map((rule) => rule.pattern)).toEqual(['vir sam'])
    expect(lost).toBe(3)
  })

  it('le dernier retiré, la ligne se referme, le focus sur elle ; un libellé appris ensuite ne la rouvre pas seul', async () => {
    const { api, user } = await opens({ labelRules: RULES.slice(0, 1) })
    await user.click(within(await show(user)).getByRole('button', { name: 'Retirer «\u202fedf\u202f»' }))
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('Aucun libellé appris.'))
    expect(setting('Ce que j’ai retenu')).toHaveFocus()
    expect(within(setting('Ce que j’ai retenu')).queryByRole('list')).not.toBeInTheDocument()
    expect(within(setting('Ce que j’ai retenu')).queryByRole('button')).not.toBeInTheDocument()
    // Proposer une règle du reste relit tout le budget, ce que le classement a retenu compris.
    api.labelRules = RULES.slice(1, 2)
    await user.click(await within(setting('Le reste du mois')).findByRole('button', { name: 'Le reste du mois' }))
    await user.click(within(setting('Le reste du mois')).getByRole('radio', { name: 'Le déduire' }))
    await user.click(within(setting('Le reste du mois')).getByRole('button', { name: 'Proposer' }))
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('1 libellé appris'))
    expect(within(setting('Ce que j’ai retenu')).getByRole('button', { name: 'Ce que j’ai retenu' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('sans réponse et toujours là : « Pas sûr que ce soit noté. », puis « Réessayer » la retire', async () => {
    const { api, user } = await opens({ labelRules: RULES.slice(0, 2) })
    // Le premier envoi et ses deux reprises automatiques se perdent en route.
    let lost = 0
    serveur.use(
      http.delete(`${API}/budget/label-rules/:id`, () => {
        if (lost === 3) return
        lost += 1
        return HttpResponse.error()
      }),
    )
    await user.click(within(await show(user)).getByRole('button', { name: 'Retirer «\u202fedf\u202f»' }))
    expect(await within(setting('Ce que j’ai retenu')).findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    await user.click(within(setting('Ce que j’ai retenu')).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('1 libellé appris'))
    expect(api.sent.map((sent) => sent.path)).toEqual([`/budget/label-rules/${RULES[0]!.id}`])
  })

  it('sans réponse et la relecture en panne : « Vérifier » relit, et la règle toujours là, « Réessayer » prend sa place sous le focus', async () => {
    const { user } = await opens({ labelRules: RULES.slice(0, 2) })
    const rules = await show(user)
    const reading = { down: true }
    serveur.use(
      http.delete(`${API}/budget/label-rules/:id`, () => HttpResponse.error()),
      http.get(`${API}/budget/label-rules`, () => (reading.down ? HttpResponse.error() : undefined)),
    )
    await user.click(within(rules).getByRole('button', { name: 'Retirer «\u202fedf\u202f»' }))
    expect(await within(setting('Ce que j’ai retenu')).findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    reading.down = false
    await user.click(within(setting('Ce que j’ai retenu')).getByRole('button', { name: 'Vérifier' }))
    expect(await within(setting('Ce que j’ai retenu')).findByRole('button', { name: 'Réessayer' })).toHaveFocus()
  })

  it('au-delà d’une page, dit « Plus de 100 » et lit la suite sur demande', async () => {
    const many = Array.from({ length: 101 }, (_, index) => labelRule({ id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, pattern: `libelle ${index}` }))
    const { user } = await opens({ labelRules: many })
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('Plus de 100 libellés appris'))
    expect(within(await show(user)).getAllByRole('listitem')).toHaveLength(100)
    await user.click(within(setting('Ce que j’ai retenu')).getByRole('button', { name: 'Voir plus' }))
    await waitFor(() => expect(within(learned()).getAllByRole('listitem')).toHaveLength(101))
    expect(settingText('Ce que j’ai retenu')).toContain('101 libellés appris')
    expect(within(setting('Ce que j’ai retenu')).queryByRole('button', { name: 'Voir plus' })).not.toBeInTheDocument()
  })

  it('la lecture en panne le dit, et « Réessayer » relit', async () => {
    fakeSettings(serveur, { labelRules: RULES.slice(0, 1) })
    serveur.use(http.get(`${API}/budget/label-rules`, () => problem(503, 'indisponible'), { once: true }))
    const user = userEvent.setup()
    mount({ at: '/budget/reglages' })
    expect(await within(await screen.findByRole('listitem', { name: 'Ce que j’ai retenu' }, { timeout: 4000 })).findByText('Je n’arrive pas à les relire.')).toBeInTheDocument()
    await user.click(within(setting('Ce que j’ai retenu')).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(settingText('Ce que j’ai retenu')).toContain('1 libellé appris'))
    // « Réessayer » part avec la panne : le focus va à la ligne relue.
    expect(setting('Ce que j’ai retenu')).toHaveFocus()
  })
})
