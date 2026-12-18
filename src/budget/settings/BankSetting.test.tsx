import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { BankConnection } from '../../api/ressources/budget-bank'
import { verifieAxe } from '../../test/axe'
import { budgetState, partnerSeat } from '../../test/budget'
import { COMMON_BANKS, CONNECTION } from '../../test/budget-bank'
import { API, mount, plain, SAM } from '../../test/budget-setup'
import { type fakeBank, fakeSettings, jointBank, jointConnection, PERSONAL_CONNECTION, personalConnection, posedSetup } from '../../test/budget-settings'

// La carte « Banque » et la ligne « Comptes perso » des réglages (spec du monde Budget, § 11.2, § 11.4, § 11.6 et § 12) sur le vrai arbre de
// routes : seul le réseau est simulé, par une fausse API qui tient les consentements du foyer et leurs versions.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => serveur.resetHandlers())
afterAll(() => serveur.close())

const setting = (name: string) => within(screen.getByRole('list', { name: 'Les réglages' })).getByRole('listitem', { name })
const settingText = (name: string) => plain(setting(name).textContent)
const bank = () => screen.getByRole('region', { name: 'Banque' })
const bankText = () => plain(bank().textContent)
const confirmation = (where: HTMLElement) => within(where).getByRole('group')
/** « Comptes perso » s'ouvre par son titre sur ses liens et ses « Débrancher ». */
const openAccounts = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(await within(setting('Comptes perso')).findByRole('button', { name: 'Comptes perso' }))

const SAM_S_BANK = 'Caisse d’Épargne Bretagne Pays de Loire. Compte joint, branché par toi. Léa peut le reprendre. Accès donné jusqu’au 12 mai 2027.'

async function opens(bank: Parameters<typeof fakeBank>[1] = {}, setup = posedSetup()) {
  const api = fakeSettings(serveur, { bank, setup }).bank
  const user = userEvent.setup()
  const rendu = mount({ at: '/budget/reglages' })
  await screen.findByRole('list', { name: 'Les réglages' }, { timeout: 4000 })
  return { api, user, ...rendu }
}

/** Léa : le compte joint est à Sam, qui seul le gère ; elle peut le reprendre. */
const leaSees = (bank: Partial<ReturnType<typeof jointBank>> = {}) => ({
  connections: [jointConnection({ owner: { first_name: 'Sam', is_me: false }, can_manage: false })],
  state: budgetState({ partner: { joined: true, first_name: 'Sam' }, bank: jointBank({ granted_by: { first_name: 'Sam', is_me: false }, can_take_over: true, ...bank }) }),
})

describe('La carte « Banque »', () => {
  it('dit la banque, qui l’a branchée, que l’autre peut la reprendre, et jusqu’à quand : celui qui a branché la renouvelle ou la débranche', async () => {
    const { container } = await opens()
    await waitFor(() => expect(bankText()).toContain(SAM_S_BANK))
    expect(await within(bank()).findByRole('link', { name: 'Renouveler' })).toHaveAttribute('href', '/budget/banque/renouveler')
    expect(within(bank()).getByRole('button', { name: 'Changer de banque' })).toBeInTheDocument()
    expect(within(bank()).getByRole('button', { name: 'Débrancher' })).toBeInTheDocument()
    expect(within(bank()).queryByRole('link', { name: 'Reprendre' })).not.toBeInTheDocument()
    await verifieAxe(container)
  })

  it('l’autre membre la lit, et peut seulement la reprendre', async () => {
    await opens(leaSees())
    await waitFor(() => expect(bankText()).toContain('Caisse d’Épargne Bretagne Pays de Loire. Compte joint, branché par Sam. Tu peux le reprendre. Accès donné jusqu’au 12 mai 2027.'))
    expect(within(bank()).getByRole('link', { name: 'Reprendre' })).toHaveAttribute('href', '/budget/banque/reprendre')
    expect(within(bank()).queryByRole('link', { name: 'Renouveler' })).not.toBeInTheDocument()
    expect(within(bank()).queryByRole('button', { name: 'Changer de banque' })).not.toBeInTheDocument()
    expect(within(bank()).queryByRole('button', { name: 'Débrancher' })).not.toBeInTheDocument()
  })

  it('ne dit pas « peut le reprendre » quand l’API ne le permet pas', async () => {
    await opens({ ...leaSees({ can_take_over: false }) })
    await waitFor(() => expect(bankText()).toContain('Compte joint, branché par Sam. Accès donné jusqu’au 12 mai 2027.'))
    expect(within(bank()).queryByRole('link', { name: 'Reprendre' })).not.toBeInTheDocument()
  })

  it('ne dit pas « Léa peut le reprendre » tant que Léa n’a pas rejoint le foyer', async () => {
    await opens({ state: budgetState({ partner: { joined: false, first_name: null }, bank: jointBank() }) })
    await waitFor(() => expect(bankText()).toContain('Compte joint, branché par toi. Accès donné jusqu’au 12 mai 2027.'))
  })

  it('un accès arrêté le dit, et se renouvelle', async () => {
    await opens({ connections: [jointConnection({ state: 'expired' })], state: budgetState({ bank: jointBank({ state: 'stopped', access_days_left: 0 }) }) })
    await waitFor(() => expect(bankText()).toContain('Compte joint, branché par toi. Léa peut le reprendre. L’accès s’est arrêté.'))
    expect(await within(bank()).findByRole('link', { name: 'Renouveler' })).toBeInTheDocument()
  })

  // Un accord donné à la banque dont le compte n'a pas été choisi (l'accès en place débranché entre-temps) : rien n'est branché ni lu.
  const choosing = (grantedBy: { first_name: string; is_me: boolean }) => ({
    connections: grantedBy.is_me ? [jointConnection({ state: 'choosing_account', read_state: null })] : [],
    state: budgetState({ partner: { joined: true, first_name: grantedBy.is_me ? 'Léa' : 'Sam' }, bank: jointBank({ state: 'choosing_account', granted_by: grantedBy }) }),
  })

  it('un compte joint encore à choisir n’est pas « branché » : celui qui a donné l’accord finit son choix, ou rebranche', async () => {
    await opens(choosing({ first_name: 'Sam', is_me: true }))
    await waitFor(() => expect(bankText()).toContain('Caisse d’Épargne Bretagne Pays de Loire. Le compte joint reste à choisir.'))
    expect(bankText()).not.toMatch(/branché par|reprendre|Accès donné/)
    expect(within(bank()).getByRole('link', { name: 'Choisir le compte' })).toHaveAttribute('href', '/budget/banque/retour?issue=received&usage=joint&geste=new')
    expect(within(bank()).getByRole('link', { name: 'Brancher le compte joint' })).toHaveAttribute('href', '/budget/banque')
    expect(within(bank()).queryByRole('link', { name: 'Renouveler' })).not.toBeInTheDocument()
    expect(within(bank()).queryByRole('button', { name: 'Débrancher' })).not.toBeInTheDocument()
  })

  it('une reprise laissée au choix du compte se finit, le joint de l’autre toujours branché : « Choisir le compte » reprend la reprise', async () => {
    const leas = jointConnection({ id: '00000000-0000-4000-8000-0000000000c1', owner: { first_name: 'Léa', is_me: false }, can_manage: false })
    const mine = jointConnection({ id: '00000000-0000-4000-8000-0000000000c2', state: 'choosing_account', read_state: null })
    await opens({
      connections: [leas, mine],
      state: budgetState({ partner: { joined: true, first_name: 'Léa' }, bank: jointBank({ granted_by: { first_name: 'Léa', is_me: false }, can_take_over: true }) }),
    })
    await waitFor(() => expect(bankText()).toContain('Compte joint, branché par Léa. Tu peux le reprendre.'))
    expect(await within(bank()).findByRole('link', { name: 'Choisir le compte' })).toHaveAttribute(
      'href',
      `/budget/banque/retour?issue=received&usage=joint&geste=take_over&remplace=${leas.id}`,
    )
    expect(within(bank()).getByRole('link', { name: 'Reprendre' })).toHaveAttribute('href', '/budget/banque/reprendre')
  })

  it('chez l’autre, un compte joint encore à choisir se dit, et se branche', async () => {
    await opens(choosing({ first_name: 'Sam', is_me: false }))
    await waitFor(() => expect(bankText()).toContain('Caisse d’Épargne Bretagne Pays de Loire. Sam n’a pas encore choisi le compte joint.'))
    expect(bankText()).not.toMatch(/branché par|reprendre|Accès donné/)
    expect(within(bank()).getByRole('link', { name: 'Brancher le compte joint' })).toHaveAttribute('href', '/budget/banque')
    expect(within(bank()).queryByRole('link', { name: 'Choisir le compte' })).not.toBeInTheDocument()
  })

  it('sans banque, mène au branchement du compte joint', async () => {
    await opens({ connections: [], state: budgetState({ bank: { ...jointBank(), state: 'none', bank_name: null, granted_by: null, valid_until: null, access_days_left: null } }) })
    await waitFor(() => expect(bankText()).toContain('Le compte joint n’est pas branché.'))
    expect(within(bank()).getByRole('link', { name: 'Brancher le compte joint' })).toHaveAttribute('href', '/budget/banque')
  })
})

// Le changement de banque efface, comme le débranchement, ce que l'ancienne banque a donné et qui n'est pas validé (§ 11.2, § 11.4) :
// la personne le lit avant de partir.
describe('Changer de banque', () => {
  it('dit d’abord ce qui sera effacé ; « Annuler » ne mène nulle part et rend le focus à « Changer de banque »', async () => {
    const { user } = await opens()
    await user.click(await within(bank()).findByRole('button', { name: 'Changer de banque' }))
    expect(plain(confirmation(bank()).textContent)).toContain(
      'Changer de banque ? Une fois la nouvelle branchée, je ne lis plus l’ancienne, et j’efface ce qu’elle m’a donné et qui n’est pas validé. Ce qui est validé reste.',
    )
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Annuler' }))
    expect(within(bank()).queryByRole('group')).not.toBeInTheDocument()
    expect(within(bank()).getByRole('button', { name: 'Changer de banque' })).toHaveFocus()
    expect(screen.getByRole('list', { name: 'Les réglages' })).toBeInTheDocument()
  })

  it('confirmé, ouvre le parcours de la nouvelle banque', async () => {
    const { user } = await opens()
    serveur.use(http.get(`${API}/budget/banks`, () => HttpResponse.json({ items: COMMON_BANKS, next_cursor: null })))
    await user.click(await within(bank()).findByRole('button', { name: 'Changer de banque' }))
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Changer de banque' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Changer de banque' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'La Banque Postale' })).toBeInTheDocument()
  })
})

describe('Débrancher le compte joint', () => {
  it('demande confirmation ; « Annuler » ne débranche rien et rend le focus à « Débrancher »', async () => {
    const { api, user } = await opens()
    await user.click(await within(bank()).findByRole('button', { name: 'Débrancher' }))
    expect(plain(confirmation(bank()).textContent)).toContain(
      'Débrancher ta banque ? Je ne lis plus rien, et j’efface ce que ta banque m’a donné et qui n’est pas validé. Ce qui est validé reste.',
    )
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Annuler' }))
    expect(within(bank()).queryByRole('group')).not.toBeInTheDocument()
    expect(within(bank()).getByRole('button', { name: 'Débrancher' })).toHaveFocus()
    expect(api.sent).toEqual([])
  })

  it('débranche à la version lue, puis la ligne relue dit qu’il n’est plus branché, le focus sur elle', async () => {
    const { api, user } = await opens()
    await user.click(await within(bank()).findByRole('button', { name: 'Débrancher' }))
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Débrancher' }))
    await waitFor(() => expect(bankText()).toContain('Le compte joint n’est pas branché.'))
    expect(api.sent).toEqual([{ method: 'DELETE', path: `/budget/bank-connections/${CONNECTION}`, ifMatch: '"v3"', key: null, body: null }])
    expect(within(bank()).getByText('Le compte joint n’est pas branché.')).toHaveFocus()
  })

  it('l’accès a changé entre-temps (412) : « Pas noté. », l’écran relit, et débrancher repart à la version relue', async () => {
    const { api, user } = await opens()
    await user.click(await within(bank()).findByRole('button', { name: 'Débrancher' }))
    api.connections = [jointConnection({ version: 4 })]
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Débrancher' }))
    expect(await within(bank()).findByText('Pas noté.')).toBeInTheDocument()
    expect(bankText()).toContain(SAM_S_BANK)
    await user.click(within(bank()).getByRole('button', { name: 'Débrancher' }))
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Débrancher' }))
    await waitFor(() => expect(bankText()).toContain('Le compte joint n’est pas branché.'))
    expect(api.sent.map((sent) => sent.ifMatch)).toEqual(['"v3"', '"v4"'])
  })

  it('sans réponse, même reprise, relit les consentements : il n’y est plus, c’est donc débranché', async () => {
    const { api, user } = await opens()
    // Le premier envoi débranche, puis lui et ses deux reprises automatiques perdent leur réponse en route.
    let lost = 0
    serveur.use(
      http.delete(`${API}/budget/bank-connections/:id`, () => {
        if (lost === 3) return
        lost += 1
        if (lost === 1) api.connections = []
        return HttpResponse.error()
      }),
    )
    await user.click(await within(bank()).findByRole('button', { name: 'Débrancher' }))
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Débrancher' }))
    await waitFor(() => expect(within(bank()).queryByRole('button', { name: 'Débrancher' })).not.toBeInTheDocument())
    expect(bankText()).not.toContain('Pas sûr')
    expect(lost).toBe(3)
  })

  it('sans réponse et toujours branché : « Pas sûr que ce soit noté. », puis « Réessayer » le débranche à la même version', async () => {
    const { api, user } = await opens()
    // Le premier envoi et ses deux reprises automatiques se perdent en route.
    let lost = 0
    serveur.use(
      http.delete(`${API}/budget/bank-connections/:id`, () => {
        if (lost === 3) return
        lost += 1
        return HttpResponse.error()
      }),
    )
    await user.click(await within(bank()).findByRole('button', { name: 'Débrancher' }))
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Débrancher' }))
    expect(await within(bank()).findByText('Pas sûr que ce soit noté.')).toBeInTheDocument()
    await user.click(within(bank()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(bankText()).toContain('Le compte joint n’est pas branché.'))
    expect(api.sent.map((sent) => sent.ifMatch)).toEqual(['"v3"'])
  })
})

describe('La ligne « Comptes perso »', () => {
  const withMine = (connections = [jointConnection(), personalConnection()]) => ({
    connections,
    state: budgetState({ bank: jointBank(), personal: { any_connected: true, mine: { connected: true, to_sort: 0, read_state: 'fresh' }, partner: { connected: false } } }),
  })

  it('dit qu’aucun n’est branché, et s’ouvre sur le parcours du compte perso', async () => {
    const { user } = await opens()
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Aucun compte perso branché.'))
    expect(within(setting('Comptes perso')).queryByRole('link')).not.toBeInTheDocument()
    await openAccounts(user)
    expect(within(setting('Comptes perso')).queryByRole('button', { name: /^Débrancher/ })).not.toBeInTheDocument()
    expect(within(setting('Comptes perso')).getByRole('link', { name: 'Brancher un compte perso' })).toHaveAttribute('href', '/budget/banque/perso')
  })

  it('dit le sien, par ses quatre derniers chiffres, jusqu’à quand, et son titulaire seul le débranche', async () => {
    const { user } = await opens(withMine())
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Ton compte perso : •••• 1234. Accès donné jusqu’au 3 mars 2027.'))
    await openAccounts(user)
    expect(within(setting('Comptes perso')).getByRole('button', { name: 'Débrancher •••• 1234' })).toBeInTheDocument()
    // Chaque accès se renouvelle chez sa banque ; un autre compte perso se branche encore.
    expect(within(setting('Comptes perso')).getByRole('link', { name: 'Renouveler •••• 1234' })).toHaveAttribute('href', `/budget/banque/renouveler?compte=${PERSONAL_CONNECTION}`)
    expect(within(setting('Comptes perso')).getByRole('link', { name: 'Brancher un compte perso' })).toBeInTheDocument()
  })

  it('dit plusieurs comptes d’un même passage, et un accès arrêté', async () => {
    const accounts = [
      { id: '00000000-0000-4000-8000-0000000000b3', last4: '1234', kind: 'CACC', chosen: true },
      { id: '00000000-0000-4000-8000-0000000000b4', last4: '5678', kind: 'CACC', chosen: true },
      { id: '00000000-0000-4000-8000-0000000000b5', last4: '9999', kind: 'CACC', chosen: false },
    ] satisfies BankConnection['accounts']
    const { user } = await opens(withMine([jointConnection(), personalConnection({ accounts, state: 'expired' })]))
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Tes comptes perso : •••• 1234, •••• 5678. L’accès s’est arrêté.'))
    // Les deux comptes du passage se débranchent ensemble : la confirmation le dit au pluriel.
    await openAccounts(user)
    await user.click(await within(setting('Comptes perso')).findByRole('button', { name: 'Débrancher •••• 1234, •••• 5678' }))
    expect(plain(confirmation(setting('Comptes perso')).textContent)).toContain(
      'Débrancher ces comptes ? Je ne lis plus rien, et j’efface toutes leurs opérations, rangées ou pas. Tes charges « à moi » et les avances que tu as validées restent.',
    )
  })

  it('celui de Léa : « Compte perso de Léa », et rien d’autre', async () => {
    const { user } = await opens({ state: budgetState({ bank: jointBank(), personal: { any_connected: true, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: true } } }) })
    await openAccounts(user)
    // Ni renouveler ni débrancher celui de Léa : seulement brancher le sien.
    await waitFor(() => expect(settingText('Comptes perso')).toBe('Comptes persoCompte perso de LéaBrancher un compte perso'))
    expect(within(setting('Comptes perso')).getAllByRole('link').map((link) => link.textContent)).toEqual(['Brancher un compte perso'])
  })

  it('en pause (§ 11.5), ne mène ni à brancher ni à renouveler, que l’API refuse, et le dit ; le sien se débranche encore', async () => {
    const setup = posedSetup()
    const paused = { ...setup, state: 'paused' as const, places: [setup.places[0]!, partnerSeat({ display_name: null, linked: false, income: null })] }
    const { user } = await opens(withMine(), paused)
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Ton compte perso : •••• 1234.'))
    await openAccounts(user)
    expect(settingText('Comptes perso')).toContain('En pause, jusqu’à ce que vous soyez deux.')
    expect(within(setting('Comptes perso')).queryByRole('link')).not.toBeInTheDocument()
    expect(within(setting('Comptes perso')).getByRole('button', { name: 'Débrancher •••• 1234' })).toBeInTheDocument()
  })

  it('en pause, sans compte à soi : rien à ouvrir, la ligne le dit', async () => {
    const setup = posedSetup()
    const paused = { ...setup, state: 'paused' as const, places: [setup.places[0]!, partnerSeat({ display_name: null, linked: false, income: null })] }
    await opens({}, paused)
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Aucun compte perso branché.'))
    expect(settingText('Comptes perso')).toContain('En pause, jusqu’à ce que vous soyez deux.')
    expect(within(setting('Comptes perso')).queryByRole('button')).not.toBeInTheDocument()
  })

  it('le débranche après confirmation : toutes ses opérations partent, la ligne relue n’en a plus, le focus sur elle', async () => {
    const { api, user } = await opens(withMine())
    await openAccounts(user)
    await user.click(await within(setting('Comptes perso')).findByRole('button', { name: 'Débrancher •••• 1234' }))
    expect(plain(confirmation(setting('Comptes perso')).textContent)).toContain(
      'Débrancher ce compte ? Je ne lis plus rien, et j’efface toutes ses opérations, rangées ou pas. Tes charges « à moi » et les avances que tu as validées restent.',
    )
    await user.click(within(confirmation(setting('Comptes perso'))).getByRole('button', { name: 'Débrancher' }))
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Aucun compte perso branché.'))
    expect(api.sent).toEqual([{ method: 'DELETE', path: `/budget/bank-connections/${PERSONAL_CONNECTION}`, ifMatch: '"v2"', key: null, body: null }])
    expect(setting('Comptes perso')).toHaveFocus()
    expect(bankText()).toContain(SAM_S_BANK)
  })
})

describe('La confirmation pendant l’envoi', () => {
  it('reste en place, son bouton occupé, tant que le débranchement court : un second toucher retombe sur elle, rien ne glisse dessous', async () => {
    const { api, user } = await opens({
      connections: [jointConnection(), personalConnection()],
      state: budgetState({ bank: jointBank(), personal: { any_connected: true, mine: { connected: true, to_sort: 0, read_state: 'fresh' }, partner: { connected: false } } }),
    })
    let release = () => {}
    const released = new Promise<void>((resolve) => (release = resolve))
    // Retenu, puis laissé à la fausse API, qui le note et débranche.
    serveur.use(http.delete(`${API}/budget/bank-connections/:id`, async () => void (await released)))
    await openAccounts(user)
    await user.click(await within(setting('Comptes perso')).findByRole('button', { name: 'Débrancher •••• 1234' }))
    const confirm = within(confirmation(setting('Comptes perso'))).getByRole('button', { name: 'Débrancher' })
    await user.click(confirm)
    await user.click(confirm)
    expect(confirmation(setting('Comptes perso'))).toContainElement(confirm)
    await waitFor(() => expect(confirm).toHaveAttribute('aria-busy', 'true'))

    release()
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Aucun compte perso branché.'))
    expect(within(setting('Comptes perso')).queryByRole('group')).not.toBeInTheDocument()
    expect(setting('Comptes perso')).toHaveFocus()
    expect(api.sent).toHaveLength(1)
  })

  it('l’envoi refusé, elle se referme, et le focus reste sur la carte relue', async () => {
    const { api, user } = await opens()
    await user.click(await within(bank()).findByRole('button', { name: 'Débrancher' }))
    api.connections = [jointConnection({ version: 4 })]
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Débrancher' }))
    expect(await within(bank()).findByText('Pas noté.')).toBeInTheDocument()
    await waitFor(() => expect(within(bank()).queryByRole('group')).not.toBeInTheDocument())
    expect(within(bank()).getByText(SAM_S_BANK)).toHaveFocus()
  })

  it('refusée sans relecture (500), elle se referme et rend le focus à « Débrancher »', async () => {
    const { user } = await opens()
    serveur.use(http.delete(`${API}/budget/bank-connections/:id`, () => HttpResponse.json({ code: 'erreur' }, { status: 500 })))
    await user.click(await within(bank()).findByRole('button', { name: 'Débrancher' }))
    await user.click(within(confirmation(bank())).getByRole('button', { name: 'Débrancher' }))
    await waitFor(() => expect(within(bank()).queryByRole('group')).not.toBeInTheDocument())
    expect(within(bank()).getByRole('button', { name: 'Débrancher' })).toHaveFocus()
  })
})

describe('L’état du budget qui ne répond pas', () => {
  it('la carte « Banque » et la ligne « Comptes perso » le disent, et se relisent, le focus sur la carte relue', async () => {
    fakeSettings(serveur, { bank: {} })
    let down = true
    serveur.use(http.get(`${API}/me/budget`, () => (down ? HttpResponse.json({ status: 503 }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } }) : undefined)))
    const user = userEvent.setup()
    mount({ at: '/budget/reglages' })
    await waitFor(() => expect(bankText()).toContain('Je n’arrive pas à relire la banque.'), { timeout: 4000 })
    expect(settingText('Comptes perso')).toContain('Je n’arrive pas à relire les comptes perso.')
    down = false
    await user.click(within(bank()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(bankText()).toContain(SAM_S_BANK))
    // « Réessayer » part avec la panne : le focus va à ce que la carte relue dit.
    expect(plain(document.activeElement?.textContent ?? null)).toBe(SAM_S_BANK)
    await openAccounts(user)
    expect(settingText('Comptes perso')).toBe('Comptes persoAucun compte perso branché.Brancher un compte perso')
  })

  it('« Réessayer » de la ligne « Comptes perso » la relit, le focus sur la ligne', async () => {
    fakeSettings(serveur, { bank: {} })
    let down = true
    serveur.use(http.get(`${API}/me/budget`, () => (down ? HttpResponse.json({ status: 503 }, { status: 503, headers: { 'Content-Type': 'application/problem+json' } }) : undefined)))
    const user = userEvent.setup()
    mount({ at: '/budget/reglages' })
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Je n’arrive pas à relire les comptes perso.'), { timeout: 4000 })
    down = false
    await user.click(within(setting('Comptes perso')).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(settingText('Comptes perso')).toContain('Aucun compte perso branché.'))
    expect(setting('Comptes perso')).toHaveFocus()
  })
})
