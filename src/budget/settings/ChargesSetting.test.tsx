import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { verifieAxe } from '../../test/axe'
import { catalog, charge, euros, LEA_SEAT, partnerSeat, SAM_SEAT, seat } from '../../test/budget'
import { API, mount, plain, problem, SAM, type Sent } from '../../test/budget-setup'
import { fakeSettings, posedSetup, proposal } from '../../test/budget-settings'

// Les lignes « Charges à deux » et « Charges perso » des réglages (spec du monde Budget, § 12 et § 12.1) sur le vrai arbre de routes,
// contre le faux plan posé : une charge à deux changée s'applique et devient une proposition à l'autre ; une charge à soi change seule.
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
const ELECTRICITY = '00000000-0000-4000-8000-0000000000e2'
const CONDO = '00000000-0000-4000-8000-0000000000e3'
const MOBILE = '00000000-0000-4000-8000-0000000000e4'
const HEALTH = '00000000-0000-4000-8000-0000000000e5'

// Le nom d'une pastille cochée porte un montant écrit par `Intl` : comparé à plat, la virgule recollée (jsdom espace chaque morceau).
const flat = (text: string | null) => plain(text).replace(/ ,/g, ',')
const named = (text: string) => (name: string) => flat(name) === text
const list = () => screen.getByRole('list', { name: 'Les réglages' })
const setting = (name: 'Charges à deux' | 'Charges perso') => within(list()).getByRole('listitem', { name })
const settingText = (name: 'Charges à deux' | 'Charges perso') => plain(setting(name).textContent)
const card = (name: string) => screen.getByRole('region', { name })
const pill = (where: string, name: string) => within(card(where)).getByRole('button', { name: named(name) })
// Les pastilles cochées d'une carte, telles qu'un lecteur d'écran les nomme (les initiales ne sont que le dessin).
const checked = (where: string) =>
  within(card(where))
    .queryAllByRole('button', { name: (name) => name.endsWith('cochée') })
    .map((button) => {
      const said = button.cloneNode(true) as HTMLElement
      said.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove())
      return flat(said.textContent)
    })
const line = (where: string, name: string) => within(card(where)).getByRole('group', { name })
const amount = (where: string, name: string) => within(line(where, name)).getByRole('textbox', { name: 'Combien\u202f?' })
const note = () => screen.getByRole('region', { name: 'La proposition' })
const noNote = () => expect(screen.queryByRole('region', { name: 'La proposition' })).not.toBeInTheDocument()
const charges = (api: { sent: Sent[] }) => api.sent.filter((sent) => sent.path.startsWith('/budget/charges'))

// Le foyer posé de `posedSetup`, et une charge à Léa : sa mutuelle, 45 € par mois.
const withHealth = () => {
  const setup = posedSetup()
  return { ...setup, charges: [...setup.charges, charge({ id: HEALTH, label: 'Mutuelle', code: 'health_insurance', theme: 6, scope: 'seat', owner_seat_id: LEA_SEAT, amount: euros(4_500) })] }
}

async function opens(options: Parameters<typeof fakeSettings>[1] = {}) {
  const api = fakeSettings(serveur, options)
  const user = userEvent.setup()
  const rendu = mount({ at: '/budget/reglages' })
  await screen.findByRole('list', { name: 'Les réglages' }, { timeout: 4000 })
  return { api, user, ...rendu }
}

async function opensShared(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(setting('Charges à deux')).getByRole('button', { name: 'Charges à deux' }))
  await within(setting('Charges à deux')).findByRole('region', { name: 'Logement' })
}

async function opensPersonal(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(setting('Charges perso')).getByRole('button', { name: 'Charges perso' }))
  await within(setting('Charges perso')).findByRole('region', { name: 'Les tiennes' })
}

// Rouvre la pastille cochée, tape le nouveau montant et l'envoie par « Entrée ».
async function changes(user: ReturnType<typeof userEvent.setup>, where: string, name: string, label: string, typed: string) {
  await user.click(pill(where, name))
  await user.clear(amount(where, label))
  await user.type(amount(where, label), `${typed}{Enter}`)
}

describe('Les charges à deux dans les réglages', () => {
  it('la ligne ouvre la liste par thème, le focus sur le premier ; une pastille dite perso y est cochée, à qui elle est', async () => {
    const { user, container } = await opens({ setup: withHealth() })
    await opensShared(user)
    const cards = within(setting('Charges à deux')).getAllByRole('region')
    expect(cards.map((region) => within(region).getByRole('heading', { level: 3 }).textContent)).toEqual(catalog().themes.map((theme) => theme.label))
    await waitFor(() => expect(document.activeElement).toBe(within(card('Logement')).getByRole('heading', { level: 3 })))
    expect(checked('Logement')).toEqual(['Loyer 950 €, à deux, cochée', 'Électricité 60 €, à deux, cochée', 'Copropriété 60 €, à deux, cochée'])
    // Le forfait mobile est à Sam, la mutuelle à Léa : leur pastille vide ouvrirait une ligne vierge, d'où un doublon.
    expect(checked('Abonnements')).toEqual(['Forfait mobile 20 €, à toi, cochée'])
    expect(checked('Santé et loisirs')).toEqual(['Mutuelle 45 €, à Léa, cochée'])
    expect(within(card('Abonnements')).queryByRole('button', { name: 'Forfait mobile' })).not.toBeInTheDocument()
    await verifieAxe(container)
  })

  it('une charge perso hors du catalogue reste dans les charges perso', async () => {
    const setup = posedSetup()
    const own = charge({ id: '00000000-0000-4000-8000-0000000000e6', label: 'Club de foot', code: null, theme: 6, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(1_500) })
    const { user } = await opens({ setup: { ...setup, charges: [...setup.charges, own] } })
    await opensShared(user)
    expect(checked('Santé et loisirs')).toEqual([])
  })

  it('« Fermer » referme la liste et rend le focus à la ligne', async () => {
    const { user } = await opens()
    await opensShared(user)
    await user.click(within(setting('Charges à deux')).getByRole('button', { name: 'Fermer' }))
    expect(within(setting('Charges à deux')).queryByRole('region')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(within(setting('Charges à deux')).getByRole('button', { name: 'Charges à deux' }))
  })

  it('corriger une charge à deux l’écrit à sa version et la propose à Léa : la ligne attend, le focus sur elle', async () => {
    const { api, user } = await opens()
    await opensShared(user)
    await changes(user, 'Logement', 'Électricité 60 €, à deux, cochée', 'Électricité', '65')
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa.'))
    expect(charges(api)).toEqual([{ method: 'PATCH', path: `/budget/charges/${ELECTRICITY}`, ifMatch: '"v1"', key: KEY, body: { amount: euros(6_500) } }])
    // Tant que Léa n'a rien dit, le dernier budget accepté vaut (§ 12.1) : le total relu est celui qui est proposé.
    await waitFor(() => expect(settingText('Charges à deux')).toContain('Proposé : 3 charges, 1 075 € par mois'))
    expect(settingText('Charges à deux')).toContain('En attente de Léa')
    expect(within(setting('Charges à deux')).queryByRole('region')).not.toBeInTheDocument()
    expect(within(setting('Charges à deux')).queryByRole('button', { name: 'Charges à deux' })).not.toBeInTheDocument()
    await waitFor(() => expect(plain(document.activeElement?.textContent ?? null)).toBe('En attente de Léa'))
  })

  it('sans réponse, la relecture la trouve écrite : notée, et la proposition qu’elle a ouverte se montre', async () => {
    const { api, user } = await opens()
    let lost = 0
    serveur.use(
      http.patch(`${API}/budget/charges/:id`, () => {
        // L'API l'a écrite et l'a proposée à Léa, mais la réponse se perd, à chaque essai.
        lost += 1
        const charges = api.setup.charges.map((said) => (said.id === ELECTRICITY ? { ...said, amount: euros(6_500), version: 2 } : said))
        api.setup = { ...api.setup, charges, plan_version: 8, totals: { ...api.setup.totals, shared: euros(107_500) } }
        api.current = { proposal: proposal({ changes: [{ type: 'charge_changed', charge_id: ELECTRICITY }] }), last_answered: null }
        return HttpResponse.error()
      }),
    )
    await opensShared(user)
    await changes(user, 'Logement', 'Électricité 60 €, à deux, cochée', 'Électricité', '65')
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa.'), { timeout: 8000 })
    expect(settingText('Charges à deux')).toContain('En attente de Léa')
    expect(lost).toBeGreaterThan(0)
  }, 15_000)

  it('en retirer une la propose aussi à Léa', async () => {
    const { api, user } = await opens()
    await opensShared(user)
    await user.click(pill('Logement', 'Électricité 60 €, à deux, cochée'))
    await user.click(within(line('Logement', 'Électricité')).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa.'))
    expect(charges(api)).toEqual([{ method: 'DELETE', path: `/budget/charges/${ELECTRICITY}`, ifMatch: '"v1"', key: null, body: null }])
    await waitFor(() => expect(settingText('Charges à deux')).toContain('2 charges, 1 010 € par mois'))
  })

  it('tant que Léa n’a pas dit « D’accord » au budget, une charge à deux change d’office et la liste reste ouverte', async () => {
    const setup = posedSetup()
    const notYet = { ...setup, places: [setup.places[0]!, partnerSeat({ income: euros(140_000), linked: true, income_confirmed: false, share_accepted: false })] }
    const { api, user } = await opens({ setup: notYet })
    await opensShared(user)
    await changes(user, 'Logement', 'Électricité 60 €, à deux, cochée', 'Électricité', '65')
    await waitFor(() => expect(pill('Logement', 'Électricité 65 €, à deux, cochée')).toHaveFocus())
    await waitFor(() => expect(settingText('Charges à deux')).toContain('3 charges, 1 075 € par mois'))
    expect(settingText('Charges à deux')).not.toContain('Proposé')
    expect(api.current.proposal).toBeNull()
    noNote()
  })

  it('le catalogue des thèmes ne se lit pas : la liste le dit, et « Réessayer » le relit', async () => {
    const { user } = await opens()
    let down = true
    serveur.use(http.get(`${API}/budget/catalog`, () => (down ? problem(503, 'indisponible') : undefined)))
    await user.click(within(setting('Charges à deux')).getByRole('button', { name: 'Charges à deux' }))
    expect(await within(setting('Charges à deux')).findByText('Je n’arrive pas à lire les thèmes.', {}, { timeout: 4000 })).toBeInTheDocument()
    down = false
    await user.click(within(setting('Charges à deux')).getByRole('button', { name: 'Réessayer' }))
    expect(await within(setting('Charges à deux')).findByRole('region', { name: 'Logement' })).toBeInTheDocument()
  })

  it('tant qu’une proposition attend, elles ne se changent pas ; les charges perso, si', async () => {
    const waiting = proposal({ author_seat_id: LEA_SEAT, author_name: 'Léa', i_am_author: false })
    await opens({ current: { proposal: waiting, last_answered: null } })
    expect(settingText('Charges à deux')).toContain('En attente de ta réponse')
    expect(within(setting('Charges à deux')).queryByRole('button', { name: 'Charges à deux' })).not.toBeInTheDocument()
    expect(within(setting('Charges perso')).getByRole('button', { name: 'Charges perso' })).toBeInTheDocument()
  })

  it('Léa a proposé entre-temps (409 proposition_en_cours) : rien ne change, sa proposition se montre et la ligne attend', async () => {
    const { api, user } = await opens()
    await opensShared(user)
    api.current = { proposal: proposal({ author_seat_id: LEA_SEAT, author_name: 'Léa', i_am_author: false }), last_answered: null }
    await changes(user, 'Logement', 'Électricité 60 €, à deux, cochée', 'Électricité', '65')
    await waitFor(() => expect(plain(note().textContent)).toContain('Léa propose un changement.'))
    await waitFor(() => expect(settingText('Charges à deux')).toContain('En attente de ta réponse'))
    expect(settingText('Charges à deux')).toContain('3 charges, 1 070 € par mois')
    expect(api.setup.charges.find((said) => said.id === ELECTRICITY)?.amount).toEqual(euros(6_000))
  })
  it('proposée par Léa, la ligne dit le total proposé, pas un total qui vaudrait déjà', async () => {
    const setup = posedSetup()
    const charges = setup.charges.map((said) => (said.id === ELECTRICITY ? { ...said, amount: euros(6_500), monthly: euros(6_500), version: 2 } : said))
    const changed = { ...setup, charges, totals: { ...setup.totals, shared: euros(107_500) } }
    await opens({ setup: changed, current: { proposal: proposal({ author_seat_id: LEA_SEAT, author_name: 'Léa', i_am_author: false, changes: [{ type: 'charge_changed', charge_id: ELECTRICITY }] }), last_answered: null } })
    expect(settingText('Charges à deux')).toContain('Proposé : 3 charges, 1 075 € par mois')
    expect(settingText('Charges à deux')).toContain('En attente de ta réponse')
  })

  it('une proposition qui ne touche pas aux charges laisse leur total tel quel', async () => {
    await opens({ current: { proposal: proposal({ author_seat_id: LEA_SEAT, author_name: 'Léa', i_am_author: false }), last_answered: null } })
    expect(settingText('Charges à deux')).toContain('3 charges, 1 070 € par mois')
    expect(settingText('Charges à deux')).not.toContain('Proposé')
  })

  it('proposée depuis un autre onglet (409 proposition_en_cours) : la ligne relit les charges et dit le total proposé', async () => {
    const { api, user } = await opens()
    await opensShared(user)
    // Dans un autre onglet, Sam vient de proposer la copropriété à 110 € par trimestre : le plan la porte déjà.
    const charges = api.setup.charges.map((said) => (said.id === CONDO ? { ...said, amount: euros(11_000), monthly: euros(3_667), version: 2 } : said))
    api.setup = { ...api.setup, charges, plan_version: 8, totals: { ...api.setup.totals, shared: euros(104_667) } }
    api.current = { proposal: proposal({ changes: [{ type: 'charge_changed', charge_id: CONDO }] }), last_answered: null }
    await changes(user, 'Logement', 'Électricité 60 €, à deux, cochée', 'Électricité', '65')
    await waitFor(() => expect(settingText('Charges à deux')).toContain('Proposé : 3 charges, 1 046,67 € par mois'))
    expect(settingText('Charges à deux')).toContain('En attente de Léa')
    expect(api.setup.charges.find((said) => said.id === ELECTRICITY)?.amount).toEqual(euros(6_000))
  })

  it('Léa a changé la charge juste avant (412) : Popote le dit, sa proposition se montre et la ligne attend', async () => {
    const { api, user } = await opens()
    await opensShared(user)
    // Léa passe l'électricité à 63 € : c'est sa proposition, et la charge avance d'une version.
    api.setup = { ...api.setup, charges: api.setup.charges.map((said) => (said.id === ELECTRICITY ? { ...said, amount: euros(6_300), monthly: euros(6_300), version: 2 } : said)) }
    api.current = { proposal: proposal({ author_seat_id: LEA_SEAT, author_name: 'Léa', i_am_author: false }), last_answered: null }
    await changes(user, 'Logement', 'Électricité 60 €, à deux, cochée', 'Électricité', '65')
    await waitFor(() => expect(plain(note().textContent)).toContain('Léa propose un changement.'))
    await waitFor(() => expect(settingText('Charges à deux')).toContain('Léa vient de changer le budget. Je te montre.'))
    expect(settingText('Charges à deux')).toContain('En attente de ta réponse')
    expect(within(setting('Charges à deux')).queryByRole('region')).not.toBeInTheDocument()
    expect(api.setup.charges.find((said) => said.id === ELECTRICITY)?.amount).toEqual(euros(6_300))
  })

  it('Léa a changé la charge juste avant (412), sans proposition : Popote le dit et la liste montre la sienne', async () => {
    const setup = posedSetup()
    const notYet = { ...setup, places: [setup.places[0]!, partnerSeat({ income: euros(140_000), linked: true, income_confirmed: false, share_accepted: false })] }
    const { api, user } = await opens({ setup: notYet })
    await opensShared(user)
    api.setup = { ...api.setup, charges: api.setup.charges.map((said) => (said.id === ELECTRICITY ? { ...said, amount: euros(6_300), monthly: euros(6_300), version: 2 } : said)) }
    await changes(user, 'Logement', 'Électricité 60 €, à deux, cochée', 'Électricité', '65')
    await waitFor(() => expect(settingText('Charges à deux')).toContain('Léa vient de changer le budget. Je te montre.'))
    expect(checked('Logement')).toContain('Électricité 63 €, à deux, cochée')
    expect(charges(api)).toHaveLength(1)
    noNote()
  })

  it('refermée puis rouverte, la liste ne redit pas que Léa a changé le budget', async () => {
    const setup = posedSetup()
    const notYet = { ...setup, places: [setup.places[0]!, partnerSeat({ income: euros(140_000), linked: true, income_confirmed: false, share_accepted: false })] }
    const { api, user } = await opens({ setup: notYet })
    await opensShared(user)
    api.setup = { ...api.setup, charges: api.setup.charges.map((said) => (said.id === ELECTRICITY ? { ...said, amount: euros(6_300), monthly: euros(6_300), version: 2 } : said)) }
    await changes(user, 'Logement', 'Électricité 60 €, à deux, cochée', 'Électricité', '65')
    await waitFor(() => expect(settingText('Charges à deux')).toContain('Léa vient de changer le budget. Je te montre.'))
    await user.click(within(setting('Charges à deux')).getByRole('button', { name: 'Fermer' }))
    await opensShared(user)
    expect(settingText('Charges à deux')).not.toContain('Léa vient de changer le budget.')
  })
})

describe('Les charges perso dans les réglages', () => {
  it('la ligne ouvre la liste par personne, la sienne d’abord', async () => {
    const { user, container } = await opens({ setup: withHealth() })
    await opensPersonal(user)
    expect(within(setting('Charges perso')).getAllByRole('region').map((region) => within(region).getByRole('heading', { level: 3 }).textContent)).toEqual([
      'Les tiennes',
      'Celles de Léa',
    ])
    expect(checked('Les tiennes')).toEqual(['Forfait mobile 20 €, à toi, cochée'])
    expect(checked('Celles de Léa')).toEqual(['Mutuelle 45 €, à Léa, cochée'])
    await verifieAxe(container)
  })

  it('corriger la sienne, ou celle de Léa, s’écrit sans proposition', async () => {
    const { api, user } = await opens({ setup: withHealth() })
    await opensPersonal(user)
    await changes(user, 'Les tiennes', 'Forfait mobile 20 €, à toi, cochée', 'Forfait mobile', '25')
    await waitFor(() => expect(pill('Les tiennes', 'Forfait mobile 25 €, à toi, cochée')).toHaveFocus())
    await changes(user, 'Celles de Léa', 'Mutuelle 45 €, à Léa, cochée', 'Mutuelle', '50')
    await waitFor(() => expect(pill('Celles de Léa', 'Mutuelle 50 €, à Léa, cochée')).toHaveFocus())
    expect(charges(api)).toEqual([
      { method: 'PATCH', path: `/budget/charges/${MOBILE}`, ifMatch: '"v1"', key: KEY, body: { amount: euros(2_500) } },
      { method: 'PATCH', path: `/budget/charges/${HEALTH}`, ifMatch: '"v1"', key: KEY, body: { amount: euros(5_000) } },
    ])
    noNote()
    expect(within(setting('Charges à deux')).getByRole('button', { name: 'Charges à deux' })).toBeInTheDocument()
  })

  it('retirer la dernière d’une personne : sa carte dit qu’il n’y en a plus, le focus sur son titre', async () => {
    const { api, user } = await opens()
    await opensPersonal(user)
    expect(plain(card('Celles de Léa').textContent)).toContain('Aucune pour l’instant.')
    await user.click(pill('Les tiennes', 'Forfait mobile 20 €, à toi, cochée'))
    await user.click(within(line('Les tiennes', 'Forfait mobile')).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(plain(card('Les tiennes').textContent)).toContain('Aucune pour l’instant.'))
    await waitFor(() => expect(document.activeElement).toBe(within(card('Les tiennes')).getByRole('heading', { level: 3 })))
    expect(charges(api)).toEqual([{ method: 'DELETE', path: `/budget/charges/${MOBILE}`, ifMatch: '"v1"', key: null, body: null }])
    noNote()
  })

  it('passer la sienne « à deux » la pose à deux, ce qui se propose à Léa, puis retire la sienne', async () => {
    const { api, user } = await opens()
    await opensPersonal(user)
    await user.click(pill('Les tiennes', 'Forfait mobile 20 €, à toi, cochée'))
    await user.click(within(line('Les tiennes', 'Forfait mobile')).getByRole('button', { name: 'À deux' }))
    await waitFor(() => expect(plain(note().textContent)).toContain('C’est proposé à Léa.'))
    await waitFor(() => expect(plain(card('Les tiennes').textContent)).toContain('Aucune pour l’instant.'))
    expect(charges(api).map(({ method, path, body }) => [method, path, body])).toEqual([
      ['POST', '/budget/charges', expect.objectContaining({ scope: 'shared', owner_seat_id: null, code: 'mobile_plan', amount: euros(2_000) })],
      ['DELETE', `/budget/charges/${MOBILE}`, null],
    ])
    await waitFor(() => expect(settingText('Charges à deux')).toContain('4 charges, 1 090 € par mois'))
  })

  it('un envoi refusé, la liste refermée puis rouverte : la charge se montre telle qu’elle est, sans « Réessayer » qui renverrait l’ancien montant', async () => {
    const { api, user } = await opens()
    serveur.use(http.patch(`${API}/budget/charges/:id`, () => problem(403, 'interdit'), { once: true }))
    await opensPersonal(user)
    await changes(user, 'Les tiennes', 'Forfait mobile 20 €, à toi, cochée', 'Forfait mobile', '25')
    expect(await within(line('Les tiennes', 'Forfait mobile')).findByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
    await user.click(within(setting('Charges perso')).getByRole('button', { name: 'Fermer' }))
    await opensPersonal(user)
    await user.click(pill('Les tiennes', 'Forfait mobile 20 €, à toi, cochée'))
    expect(plain((amount('Les tiennes', 'Forfait mobile') as HTMLInputElement).value)).toBe('20 €')
    expect(within(line('Les tiennes', 'Forfait mobile')).queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument()
    expect(charges(api)).toEqual([])
  })

  it('un envoi encore en route quand la liste se referme : son refus, arrivé après, ne revient pas sur la liste rouverte', async () => {
    const { user } = await opens({ setup: withHealth() })
    let answer = () => {}
    const answered = new Promise<void>((resolve) => (answer = resolve))
    serveur.use(
      http.patch(
        `${API}/budget/charges/${MOBILE}`,
        async () => {
          await answered
          return problem(403, 'interdit')
        },
        { once: true },
      ),
    )
    await opensPersonal(user)
    await changes(user, 'Les tiennes', 'Forfait mobile 20 €, à toi, cochée', 'Forfait mobile', '25')
    await user.click(within(setting('Charges perso')).getByRole('button', { name: 'Fermer' }))
    await opensPersonal(user)
    answer()
    // Les écritures passent une à une : la mutuelle notée, le refus du forfait est arrivé avant elle.
    await changes(user, 'Celles de Léa', 'Mutuelle 45 €, à Léa, cochée', 'Mutuelle', '50')
    await waitFor(() => expect(pill('Celles de Léa', 'Mutuelle 50 €, à Léa, cochée')).toHaveFocus())
    await user.click(pill('Les tiennes', 'Forfait mobile 20 €, à toi, cochée'))
    expect(within(line('Les tiennes', 'Forfait mobile')).queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument()
  })

  it('budget en pause (§ 11.5) : seule la sienne, qui ne passe ni à deux ni à la place partie', async () => {
    const setup = posedSetup()
    const paused = { ...setup, state: 'paused' as const, places: [setup.places[0]!, partnerSeat({ display_name: null, linked: false, income: null })] }
    const { user } = await opens({ setup: paused })
    await opensPersonal(user)
    expect(within(setting('Charges perso')).getAllByRole('region').map((region) => within(region).getByRole('heading', { level: 3 }).textContent)).toEqual(['Les tiennes'])
    await user.click(pill('Les tiennes', 'Forfait mobile 20 €, à toi, cochée'))
    expect(within(line('Les tiennes', 'Forfait mobile')).queryByRole('button', { name: 'À deux' })).not.toBeInTheDocument()
    expect(within(line('Les tiennes', 'Forfait mobile')).queryByRole('button', { name: 'À L’autre' })).not.toBeInTheDocument()
    expect(within(line('Les tiennes', 'Forfait mobile')).getByRole('button', { name: 'À moi' })).toBeInTheDocument()
  })

  it('sans l’autre dans le foyer, seule la sienne', async () => {
    const setup = posedSetup()
    const { user } = await opens({ setup: { ...setup, places: [seat({ income: euros(260_000), income_confirmed: true, share_accepted: true })] } })
    await opensPersonal(user)
    expect(within(setting('Charges perso')).getAllByRole('region').map((region) => within(region).getByRole('heading', { level: 3 }).textContent)).toEqual(['Les tiennes'])
  })
})
