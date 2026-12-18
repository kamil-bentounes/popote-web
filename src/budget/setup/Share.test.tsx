import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Setup, ShareOptions } from '../../api/ressources/budget-setup'
import { verifieAxe } from '../../test/axe'
import { connection } from '../../test/budget-bank'
import { budgetState, charge, chargesDraft, euros, forgottenList, LEA_SEAT, partnerSeat, SAM_SEAT, seat } from '../../test/budget'
import { API, bubbleText, fakeDraft, mount, plain, SAM, shareOptions, type Sent } from '../../test/budget-setup'

// Le partage de « Poser le budget » (spec du monde Budget, § 5.4) : les trois règles, les parts que rend l'API, « Autre » et ses
// deux curseurs, puis « C'est bon », contre le faux brouillon qui tient ses versions comme l'API.
const serveur = setupServer()
beforeAll(() => serveur.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => serveur.use(http.get(`${API}/me`, () => HttpResponse.json(SAM))))
afterEach(() => {
  serveur.resetHandlers()
  serveur.events.removeAllListeners()
  localStorage.clear()
  sessionStorage.clear()
})
afterAll(() => serveur.close())

const KEY = expect.stringMatching(/^"[0-9a-f-]{36}"$/)

const card = () => screen.getByRole('region', { name: 'Le partage' })
const radio = (name: string) => within(card()).getByRole('radio', { name })
const checked = () => within(card()).queryAllByRole('radio').filter((one) => (one as HTMLInputElement).checked).map((one) => one.getAttribute('value'))
const parts = () => within(card()).getAllByRole('listitem').map((item) => plain(item.textContent))
const sum = () => plain(within(card()).getByText(/^=/).textContent)
const slider = (name: string) => within(card()).getByRole('slider', { name }) as HTMLInputElement
const confirm = () => within(card()).getByRole('button', { name: 'C’est bon' })
const steps = () => within(screen.getByRole('list', { name: 'Les étapes' })).getAllByRole('listitem').map((item) => plain(item.textContent))
const shareWrites = (api: { sent: Sent[] }) => api.sent.filter((sent) => sent.path === '/budget/share' || sent.path === '/budget/plan-validations')
// Les demandes de calcul reçues par l'API, par leur `custom_bps` (absent : `null`).
function asked() {
  const seen: (string | null)[] = []
  serveur.events.on('request:start', ({ request }) => {
    const url = new URL(request.url)
    if (url.pathname.endsWith('/budget/share-options')) seen.push(url.searchParams.get('custom_bps'))
  })
  return seen
}

// Le foyer de Sam (2 600 €) et Léa (1 400 €) au partage : trois charges à deux, 1 070 € par mois, et une à Sam.
const said = [
  charge({ label: 'Loyer', code: 'rent', amount: euros(95_000) }),
  charge({ id: '00000000-0000-4000-8000-0000000000e2', label: 'Électricité', code: 'electricity', amount: euros(6_000) }),
  charge({ id: '00000000-0000-4000-8000-0000000000e3', label: 'Copropriété', code: 'condo', amount: euros(18_000), period: 'quarter', due_month: 1 }),
  charge({ id: '00000000-0000-4000-8000-0000000000e4', label: 'Forfait mobile', code: 'mobile_plan', theme: 5, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(2_000) }),
]
const shareDraft = (overrides: Partial<Setup> = {}) => chargesDraft({ plan_version: 7, step: 'share', theme: null, charges: said, ...overrides })
const incomes = (sam: number, lea: number) => [seat({ income: euros(sam) }), partnerSeat({ income: euros(lea) })]

async function opens(draft: Setup = shareDraft(), { reduced = false, before = () => {} } = {}) {
  const api = fakeDraft(serveur, draft)
  before()
  const user = userEvent.setup()
  const rendu = mount({ reduced })
  await screen.findByRole('region', { name: 'Le partage' }, { timeout: 4000 })
  return { api, user, ...rendu }
}

// Les montants affichés, une fois calculés.
const computed = () => waitFor(() => expect(within(card()).queryByText('Je calcule…')).toBeNull())

describe('« Poser le budget » : le partage', () => {
  it('après « C’est tout bon », le ticket tamponné, puis le partage : « Selon les revenus » proposé, les parts et leur somme de l’API', async () => {
    fakeDraft(serveur, chargesDraft({ plan_version: 7, theme: null, charges: said, forgotten: forgottenList() }))
    const user = userEvent.setup()
    mount()
    await user.click(await within(await screen.findByRole('region', { name: 'On oublie souvent' }, { timeout: 4000 })).findByRole('button', { name: 'Rien de tout ça' }))
    await user.click(await screen.findByRole('button', { name: 'C’est tout bon' }))
    await within(screen.getByRole('region', { name: 'À deux' })).findByText('Validé')
    expect(screen.queryByRole('region', { name: 'Le partage' })).toBeNull()
    const heading = await screen.findByRole('heading', { level: 2, name: 'Le partage' }, { timeout: 3000 })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.queryByRole('region', { name: 'À deux' })).toBeNull()
    expect(bubbleText()).toBe('Qui verse combien ? Je propose selon vos revenus.')
    expect(checked()).toEqual(['income'])
    await computed()
    expect(parts()).toEqual(['Sam verse 696 € 27 % de son salaire', 'Léa verse 375 € 27 % de son salaire'])
    expect(sum()).toBe('= 1 071 € par mois sur le compte joint, pour vos 3 charges.')
  }, 10_000)

  it('la barre et la pastille de chacun ont sa couleur au foyer ; une place encore sans personne, la première libre', async () => {
    await opens(shareDraft({ places: [seat({ income: euros(260_000), color_slot: 4 }), partnerSeat({ income: euros(140_000), color_slot: null })] }))
    await computed()
    const tones = [...card().querySelectorAll('i')].flatMap((mark) => /\bbg-(\w+)\b/.exec(mark.className)?.[1] ?? [])
    expect(tones).toEqual(['rose', 'jaune', 'rose', 'jaune'])
  })

  it('en mouvement réduit : le ticket tamponné, sans confettis, puis le partage', async () => {
    fakeDraft(serveur, chargesDraft({ plan_version: 7, theme: null, charges: said, forgotten: forgottenList() }))
    const user = userEvent.setup()
    mount({ reduced: true })
    await user.click(await within(await screen.findByRole('region', { name: 'On oublie souvent' }, { timeout: 4000 })).findByRole('button', { name: 'Rien de tout ça' }))
    await user.click(await screen.findByRole('button', { name: 'C’est tout bon' }))
    await within(screen.getByRole('region', { name: 'À deux' })).findByText('Validé')
    expect(await screen.findByRole('region', { name: 'Le partage' }, { timeout: 3000 })).toBeTruthy()
    expect(document.querySelector('[data-confettis]')).toBeNull()
  }, 10_000)

  it('repris au partage : la carte, sans ticket ; chaque règle a ses parts, et Popote dit ce qu’elles demandent ; choisir n’écrit rien', async () => {
    const { api, user } = await opens()
    expect(screen.queryByRole('region', { name: 'À deux' })).toBeNull()
    await user.click(radio('Moitié-moitié'))
    expect(checked()).toEqual(['half'])
    await computed()
    expect(bubbleText()).toBe('535 € chacun. Léa y laisserait 38 % de son salaire, toi 21 %.')
    expect(parts()).toEqual(['Sam verse 535 € 21 % de son salaire', 'Léa verse 535 € 38 % de son salaire'])
    expect(sum()).toBe('= 1 070 € par mois sur le compte joint, pour vos 3 charges.')
    await user.click(radio('Selon les revenus'))
    expect(bubbleText()).toBe('Le même effort. Chacun verse 27 % de ce qu’il gagne.')
    expect(api.sent).toEqual([])
  })

  it('« C’est bon » choisit la règle puis pose le budget, une seule fois même touché deux fois : Popote dit ce que chacun verse, puis l’étape Banque', async () => {
    const { api, user } = await opens()
    await computed()
    await user.dblClick(confirm())
    await waitFor(() => expect(bubbleText()).toBe('C’est réglé ! Chaque mois : toi 696 €, Léa 375 €.'))
    expect(shareWrites(api)).toEqual([
      { method: 'PUT', path: '/budget/share', ifMatch: '"v7"', key: null, body: { rule: 'income' } },
      { method: 'POST', path: '/budget/plan-validations', ifMatch: null, key: KEY, body: { plan_version: 8 } },
    ])
    expect(parts()).toEqual(['Sam verse 696 € 27 % de son salaire', 'Léa verse 375 € 27 % de son salaire, à confirmer'])
    expect(within(card()).queryAllByRole('radio')).toEqual([])
    // Spec § 5.5 : après le partage, la banque ; « Plus tard » laisse le budget marcher à la main.
    const connect = await within(card()).findByRole('link', { name: 'Brancher le compte joint' })
    expect(connect.getAttribute('href')).toBe('/budget/banque')
    expect(within(card()).getByRole('link', { name: 'Plus tard' }).getAttribute('href')).toBe('/budget')
    expect(within(card()).queryByRole('link', { name: 'Voir le budget' })).toBeNull()
    expect(steps()).toEqual(['Revenus, faite', 'Charges, faite', 'Partage, faite', 'Banque, en cours'])
    // « C'est bon » part avec la pose : le focus passe au titre de l'étape suivante (§ 18), puis Tab mène à la banque.
    await waitFor(() => expect(within(card()).getByRole('heading', { level: 2, name: 'La banque' })).toHaveFocus())
    await user.tab()
    expect(connect).toHaveFocus()
  })

  it('arrivé par l’écran Budget lu en brouillon, « Plus tard » mène au budget posé, sans va-et-vient entre les deux écrans', async () => {
    const api = fakeDraft(serveur, shareDraft())
    const draftingFrom = { ...budgetState().setup, state: 'drafting' as const, step: 'share' as const }
    let budgetReads = 0
    serveur.use(
      http.get(`${API}/me/budget`, () => {
        budgetReads += 1
        return HttpResponse.json(api.draft.state === 'posed' ? budgetState() : budgetState({ setup: draftingFrom }))
      }),
    )
    const user = userEvent.setup()
    mount({ at: '/budget' })
    await screen.findByRole('region', { name: 'Le partage' }, { timeout: 4000 })
    await computed()
    await user.click(confirm())
    await user.click(await within(card()).findByRole('link', { name: 'Plus tard' }))
    // L'état `['budget']` gardé du premier passage dit encore « brouillon » : l'écran Budget le relit avant d'y croire.
    const settings = await screen.findByRole('link', { name: 'Réglages du budget' }, { timeout: 4000 })
    const readsOnArrival = budgetReads
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(settings).toBeInTheDocument()
    expect(document.title).toBe('Budget · Popote')
    expect(budgetReads).toBe(readsOnArrival)
  })

  it('posé quand le compte joint est déjà branché (un budget reposé après une pause) : seulement « Voir le budget »', async () => {
    const { api, user } = await opens()
    api.connections.push(connection({ state: 'connected', read_state: 'ok' }))
    await computed()
    await user.click(confirm())
    const seeBudget = await within(card()).findByRole('link', { name: 'Voir le budget' })
    expect(seeBudget.getAttribute('href')).toBe('/budget')
    expect(within(card()).queryByRole('link', { name: 'Brancher le compte joint' })).toBeNull()
    await waitFor(() => expect(seeBudget).toHaveFocus())
  })

  it('un budget déjà posé ne se repose pas : « Poser le budget » mène à l’écran Budget', async () => {
    fakeDraft(serveur, shareDraft({ state: 'posed', share_rule: 'half' }))
    serveur.use(http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState())))
    mount()
    await waitFor(() => expect(document.title).toBe('Budget · Popote'), { timeout: 4000 })
    expect(screen.queryByRole('region', { name: 'Le partage' })).toBeNull()
  })

  it('posé par Léa avec une autre règle pendant « C’est bon » : pas de « C’est réglé ! » sur des parts qui ne sont pas les siennes, l’écran Budget', async () => {
    const { api, user } = await opens()
    await computed()
    serveur.use(
      http.get(`${API}/me/budget`, () => HttpResponse.json(budgetState())),
      // Léa pose le budget en moitié-moitié juste avant la pose de Sam, qui arrive à une autre version.
      http.post(
        `${API}/budget/plan-validations`,
        () => {
          api.draft = { ...api.draft, state: 'posed', share_rule: 'half', plan_version: api.draft.plan_version + 1 }
        },
        { once: true },
      ),
    )
    await user.click(confirm())
    await waitFor(() => expect(document.title).toBe('Budget · Popote'), { timeout: 4000 })
    expect(shareWrites(api).map((sent) => sent.path)).toEqual(['/budget/share', '/budget/plan-validations'])
  })

  it('les montants sont ceux de l’API, au centime : l’écran ne recalcule rien', async () => {
    const odd: ShareOptions = {
      total: euros(107_000),
      custom_bps: null,
      rules: [
        {
          rule: 'income',
          available: true,
          sum: euros(107_007),
          parts: [
            { seat_id: SAM_SEAT, slot: 1, share: euros(69_550), effort_percent: 26 },
            { seat_id: LEA_SEAT, slot: 2, share: euros(37_457), effort_percent: 28 },
          ],
        },
        { rule: 'half', available: true, sum: euros(107_000), parts: [] },
      ],
    }
    await opens(shareDraft(), { before: () => serveur.use(http.get(`${API}/budget/share-options`, () => HttpResponse.json(odd))) })
    await computed()
    expect(parts()).toEqual(['Sam verse 695,50 € 26 % de son salaire', 'Léa verse 374,57 € 28 % de son salaire'])
    expect(sum()).toBe('= 1 070,07 € par mois sur le compte joint, pour vos 3 charges.')
  })

  it('« Autre » : deux curseurs liés qui font toujours 100 ; l’API calcule à l’arrêt, et « C’est bon » envoie la part de la première place', async () => {
    const { api, user } = await opens()
    const requests = asked()
    await user.click(radio('Autre'))
    expect(bubbleText()).toBe('À vous de voir. Dis-moi les deux parts.')
    expect([slider('Ta part').value, slider('La part de Léa').value]).toEqual(['50', '50'])
    expect(slider('Ta part').getAttribute('aria-valuetext')).toBe('50\u202f%')
    fireEvent.change(slider('Ta part'), { target: { value: '60' } })
    expect([slider('Ta part').value, slider('La part de Léa').value]).toEqual(['60', '40'])
    fireEvent.change(slider('La part de Léa'), { target: { value: '25' } })
    expect([slider('Ta part').value, slider('La part de Léa').value]).toEqual(['75', '25'])
    expect(slider('La part de Léa').getAttribute('aria-valuetext')).toBe('25\u202f%')
    // La piste du curseur du système se remplit jusqu'à la poignée : la piste native de WebKit sur iPhone se voit à peine.
    expect([slider('Ta part'), slider('La part de Léa')].map((range) => range.closest<HTMLElement>('.curseur-glissiere')?.style.getPropertyValue('--part'))).toEqual(['0.75', '0.25'])
    await computed()
    expect(parts()).toEqual(['Sam verse 803 € 31 % de son salaire', 'Léa verse 268 € 19 % de son salaire'])
    // Un seul calcul pour les deux gestes : celui de l'arrêt, à 75 %.
    expect(requests).toEqual(['5000', '7500'])
    await user.click(confirm())
    await waitFor(() => expect(bubbleText()).toBe('C’est réglé ! Chaque mois : toi 803 €, Léa 268 €.'))
    expect(shareWrites(api)[0]?.body).toEqual({ rule: 'custom', custom_bps: 7500 })
  })

  it('« Autre » : une part qui dépasse un salaire, Popote le dit, sans retenir « C’est bon »', async () => {
    const { user } = await opens(shareDraft({ places: incomes(80_000, 50_000) }))
    await user.click(radio('Autre'))
    await computed()
    expect(parts()).toEqual(['Sam verse 535 € 67 % de son salaire', 'Léa verse 535 € 107 % de son salaire'])
    expect(bubbleText()).toBe('Plus que le salaire de Léa. Léa y laisserait 107 %. C’est voulu ?')
    expect(confirm()).not.toHaveAttribute('aria-disabled')
    fireEvent.change(slider('Ta part'), { target: { value: '100' } })
    await computed()
    expect(bubbleText()).toBe('Plus que ton salaire. Tu y laisserais 134 %. C’est voulu ?')
    fireEvent.change(slider('Ta part'), { target: { value: '70' } })
    await computed()
    expect(bubbleText()).toBe('À vous de voir. Dis-moi les deux parts.')
  })

  it('« Autre » : les deux parts au-delà des deux salaires, Popote le dit d’une phrase', async () => {
    const { user } = await opens(shareDraft({ places: incomes(50_000, 50_000) }))
    await user.click(radio('Autre'))
    await computed()
    expect(bubbleText()).toBe('Plus que vos deux salaires. Toi 107 %, Léa 107 %. C’est voulu ?')
  })

  it('« Autre », vu par Léa (deuxième place) : la part envoyée reste celle de Sam, la première', async () => {
    const places = [seat({ is_me: false, income: euros(260_000) }), partnerSeat({ is_me: true, income: euros(140_000) })]
    const { api, user } = await opens(shareDraft({ places }))
    const requests = asked()
    await user.click(radio('Autre'))
    expect(within(card()).getAllByRole('slider')).toEqual([slider('La part de Sam'), slider('Ta part')])
    fireEvent.change(slider('Ta part'), { target: { value: '30' } })
    expect(slider('La part de Sam').value).toBe('70')
    await computed()
    expect(parts()).toEqual(['Sam verse 749 € 29 % de son salaire', 'Léa verse 321 € 23 % de son salaire'])
    expect(requests.at(-1)).toBe('7000')
    await user.click(confirm())
    await waitFor(() => expect(bubbleText()).toBe('C’est réglé ! Chaque mois : toi 321 €, Sam 749 €.'))
    expect(shareWrites(api)[0]?.body).toEqual({ rule: 'custom', custom_bps: 7000 })
  })

  it('pendant le calcul, « Je calcule… » et « C’est bon » en pause, au clavier aussi ; une réponse lente ne remplace pas une plus récente', async () => {
    let answerSlow = () => {}
    const slow = new Promise<void>((resolve) => (answerSlow = resolve))
    const { api, user } = await opens(shareDraft(), {
      before: () =>
        serveur.use(
          http.get(`${API}/budget/share-options`, async ({ request }) => {
            if (new URL(request.url).searchParams.get('custom_bps') !== '5000') return
            await slow
            // Ce que l'API aurait rendu pour un autre brouillon : s'il s'affichait, le test le verrait.
            return HttpResponse.json({ ...shareOptions(shareDraft(), 5000), rules: shareOptions(shareDraft({ places: incomes(100_000, 100_000) }), 5000).rules })
          }),
        ),
    })
    await user.click(radio('Autre'))
    expect(within(card()).getByText('Je calcule…')).toBeTruthy()
    expect(confirm().getAttribute('aria-disabled')).toBe('true')
    confirm().focus()
    await user.keyboard('{Enter}')
    fireEvent.change(slider('Ta part'), { target: { value: '60' } })
    expect(within(card()).getByText('Je calcule…')).toBeTruthy()
    confirm().focus()
    await user.keyboard(' ')
    await computed()
    expect(parts()).toEqual(['Sam verse 642 € 25 % de son salaire', 'Léa verse 428 € 31 % de son salaire'])
    answerSlow()
    await delay(50)
    expect(parts()).toEqual(['Sam verse 642 € 25 % de son salaire', 'Léa verse 428 € 31 % de son salaire'])
    expect(confirm().getAttribute('aria-disabled')).toBeNull()
    expect(api.sent).toEqual([])
  })

  it('deux revenus à 0 : « Selon les revenus » absent, aucune règle choisie d’avance, « C’est bon » en pause', async () => {
    const { api, user } = await opens(shareDraft({ places: incomes(0, 0) }))
    await waitFor(() => expect(within(card()).getAllByRole('radio')).toHaveLength(2))
    expect(within(card()).queryByRole('radio', { name: 'Selon les revenus' })).toBeNull()
    expect(checked()).toEqual([])
    expect(bubbleText()).toBe('Qui verse combien ? Choisis comment partager.')
    expect(within(card()).queryByRole('list')).toBeNull()
    expect(confirm().getAttribute('aria-disabled')).toBe('true')
    await user.click(confirm())
    expect(api.sent).toEqual([])
    await user.click(radio('Moitié-moitié'))
    await computed()
    expect(parts()).toEqual(['Sam verse 535 € sans revenu', 'Léa verse 535 € sans revenu'])
    await user.click(confirm())
    await waitFor(() => expect(bubbleText()).toBe('C’est réglé ! Chaque mois : toi 535 €, Léa 535 €.'))
    expect(shareWrites(api)[0]?.body).toEqual({ rule: 'half' })
  })

  it('un revenu à 0 : « Selon les revenus » met tout sur l’autre, et Popote le dit avant de valider', async () => {
    await opens(shareDraft({ places: incomes(260_000, 0) }))
    await computed()
    expect(bubbleText()).toBe('Tout sur toi. Sans revenu, Léa ne verse rien.')
    expect(parts()).toEqual(['Sam verse 1 070 € 41 % de son salaire', 'Léa verse 0 € sans revenu'])
  })

  it('un revenu à 0, le sien : Popote dit que tout va sur l’autre', async () => {
    await opens(shareDraft({ places: incomes(0, 140_000) }))
    await computed()
    expect(bubbleText()).toBe('Tout sur Léa. Sans revenu, tu ne verses rien.')
  })

  it('le budget a changé ailleurs : rien n’est posé, Popote le dit et montre les nouvelles parts ; « C’est bon » repart à jour', async () => {
    const { api, user } = await opens()
    await computed()
    api.draft = { ...api.draft, plan_version: 8, places: incomes(260_000, 150_000) }
    await user.click(confirm())
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
    await waitFor(() => expect(parts()).toEqual(['Sam verse 679 € 26 % de son salaire', 'Léa verse 392 € 26 % de son salaire']))
    expect(shareWrites(api).map((sent) => sent.path)).toEqual(['/budget/share'])
    await user.click(confirm())
    await waitFor(() => expect(bubbleText()).toBe('C’est réglé ! Chaque mois : toi 679 €, Léa 392 €.'))
    expect(shareWrites(api).map(({ method, ifMatch, body }) => ({ method, ifMatch, body }))).toEqual([
      { method: 'PUT', ifMatch: '"v7"', body: { rule: 'income' } },
      { method: 'PUT', ifMatch: '"v8"', body: { rule: 'income' } },
      { method: 'POST', ifMatch: null, body: { plan_version: 9 } },
    ])
  })

  it('la pose refusée par l’API : « Pas noté. », et « Réessayer » la rejoue avec sa clé, sans rechoisir la règle', async () => {
    const { api, user } = await opens()
    serveur.use(
      http.post(
        `${API}/budget/plan-validations`,
        async ({ request }) => {
          api.sent.push({ method: 'POST', path: '/budget/plan-validations', ifMatch: null, key: request.headers.get('Idempotency-Key'), body: await request.json() })
          return HttpResponse.json({ title: 'Panne', status: 500, code: 'erreur_interne' }, { status: 500, headers: { 'Content-Type': 'application/problem+json' } })
        },
        { once: true },
      ),
    )
    await computed()
    await user.click(confirm())
    await within(card()).findByText('Pas noté.')
    expect(confirm().getAttribute('aria-busy')).toBeNull()
    await user.click(within(card()).getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(bubbleText()).toBe('C’est réglé ! Chaque mois : toi 696 €, Léa 375 €.'))
    const [put, first, second] = shareWrites(api)
    expect(put?.path).toBe('/budget/share')
    expect(second?.key).toBe(first?.key)
    expect(shareWrites(api)).toHaveLength(3)
  })

  it('un budget incomplet n’est pas posé : la carte dit quoi faire', async () => {
    const { user } = await opens()
    serveur.use(
      http.post(
        `${API}/budget/plan-validations`,
        () => HttpResponse.json({ title: 'Incomplet', status: 422, code: 'budget_incomplet', reasons: ['revenu_manquant'] }, { status: 422, headers: { 'Content-Type': 'application/problem+json' } }),
        { once: true },
      ),
    )
    await computed()
    await user.click(confirm())
    expect(await within(card()).findByText('Il manque quelque chose au budget : reviens sur les revenus ou les charges.')).toBeTruthy()
    // La règle est enregistrée, le budget n'est pas posé : Popote ne dit pas « C'est réglé ! ».
    expect(bubbleText()).toBe('Le même effort. Chacun verse 27 % de ce qu’il gagne.')
  })

  it('le calcul en panne : la carte le dit, et « Réessayer » le relance', async () => {
    const { user } = await opens(shareDraft(), {
      before: () =>
        serveur.use(http.get(`${API}/budget/share-options`, () => HttpResponse.json({ title: 'Panne', status: 500, code: 'erreur_interne' }, { status: 500, headers: { 'Content-Type': 'application/problem+json' } }), { once: true })),
    })
    expect(await within(card()).findByText('Je n’arrive pas à calculer les parts.')).toBeTruthy()
    expect(confirm().getAttribute('aria-disabled')).toBe('true')
    await user.click(within(card()).getByRole('button', { name: 'Réessayer' }))
    await computed()
    expect(parts()).toEqual(['Sam verse 696 € 27 % de son salaire', 'Léa verse 375 € 27 % de son salaire'])
  })

  it('n’a aucune faute d’accessibilité détectable : selon les revenus, « Autre », puis réglé', async () => {
    const { container, user } = await opens()
    await computed()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(radio('Autre'))
    await computed()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(confirm())
    await within(card()).findByRole('link', { name: 'Brancher le compte joint' })
    expect(await verifieAxe(container)).toEqual([])
  })
})
