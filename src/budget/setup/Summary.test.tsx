import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import type { Setup } from '../../api/ressources/budget-setup'
import { verifieAxe } from '../../test/axe'
import { catalog, charge, chargesDraft, euros, forgottenList, LEA_SEAT, SAM_SEAT } from '../../test/budget'
import { API, bubbleText, fakeDraft, mount, plain, SAM, type Sent } from '../../test/budget-setup'

// La fin des charges de « Poser le budget » (spec du monde Budget, § 5.3) : la carte des oublis, puis le récapitulatif et « C'est
// tout bon », contre le faux brouillon qui tient ses versions comme l'API.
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

const flat = (text: string | null) => plain(text).replace(/ ,/g, ',')
const named = (text: string) => (name: string) => flat(name) === text
const forgottenCard = () => screen.getByRole('region', { name: 'On oublie souvent' })
const pills = () =>
  within(forgottenCard())
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('aria-expanded'))
    .map((button) => {
      const said = button.cloneNode(true) as HTMLElement
      said.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove())
      return flat(said.textContent)
    })
const cardButton = () => within(forgottenCard()).getByRole('button', { name: /^(Rien de tout ça|C’est tout)$/ })
const line = (name: string) => within(forgottenCard()).getByRole('group', { name })
const ticket = () => screen.getByRole('region', { name: 'À deux' })
const people = () => within(screen.getByRole('list', { name: 'Les charges de chacun' })).getAllByRole('listitem').map((item) => plain(item.textContent))
const allGood = () => screen.getByRole('button', { name: 'C’est tout bon' })
const steps = () => within(screen.getByRole('list', { name: 'Les étapes' })).getAllByRole('listitem').map((item) => plain(item.textContent))
const rail = () => within(screen.getByRole('list', { name: 'Les thèmes' })).getAllByRole('listitem').map((item) => plain(item.textContent))
const planWrites = (api: { sent: Sent[] }) => api.sent.filter((sent) => sent.path === '/budget/plan')
// Motion saute à l'état final en test : le calque des confettis ne vit qu'un instant, on le guette dès qu'il paraît.
function watchFor(selector: string) {
  let seen = false
  const observer = new MutationObserver(() => {
    seen ||= document.querySelector(selector) !== null
  })
  observer.observe(document.body, { childList: true, subtree: true })
  onTestFinished(() => observer.disconnect())
  return () => seen
}
const watchConfetti = () => watchFor('[data-confettis="en-vol"]')

// Le foyer de Sam et Léa au bout des sept thèmes : deux charges à deux (l'une par trimestre), deux à Sam, une à Léa.
const said = [
  charge(),
  charge({ id: '00000000-0000-4000-8000-0000000000e2', label: 'Copropriété', code: 'condo', amount: euros(24_000), period: 'quarter', due_month: 1 }),
  charge({ id: '00000000-0000-4000-8000-0000000000e3', label: 'Crédit conso', code: 'consumer_credit', theme: 2, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(45_000) }),
  charge({ id: '00000000-0000-4000-8000-0000000000e4', label: 'Forfait mobile', code: 'mobile_plan', theme: 5, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(2_000) }),
  charge({ id: '00000000-0000-4000-8000-0000000000e5', label: 'Prêt personnel', code: 'personal_loan', theme: 2, scope: 'seat', owner_seat_id: LEA_SEAT, amount: euros(30_000) }),
]
const doneDraft = (overrides: Partial<Setup> = {}) => chargesDraft({ theme: null, charges: said, forgotten: forgottenList(), ...overrides })

async function opens(draft: Setup = doneDraft(), { reduced = false } = {}) {
  const api = fakeDraft(serveur, draft)
  const user = userEvent.setup()
  const rendu = mount({ reduced })
  await screen.findByRole('list', { name: 'Les thèmes' }, { timeout: 4000 })
  return { api, user, ...rendu }
}

// Au bout des oublis : le récapitulatif remplace la carte.
async function summary(draft: Setup = doneDraft(), options = {}) {
  const opened = await opens(draft, options)
  await opened.user.click(await within(await screen.findByRole('region', { name: 'On oublie souvent' })).findByRole('button', { name: 'Rien de tout ça' }))
  await screen.findByRole('region', { name: 'À deux' })
  return opened
}

describe('« Poser le budget » : les oublis', () => {
  it('après le dernier thème, la carte « On oublie souvent » : les oublis de l’API, aucune charge déjà posée ; Popote le dit', async () => {
    const posted = charge({ id: '00000000-0000-4000-8000-0000000000e6', label: 'Taxe foncière', code: 'property_tax', period: 'year', due_month: 10, amount: euros(90_000) })
    const { api, user } = await opens(chargesDraft({ theme: 7, charges: [posted], forgotten: forgottenList() }))
    await user.click(await screen.findByRole('button', { name: 'Rien ici' }))
    const heading = await screen.findByRole('heading', { level: 2, name: 'On oublie souvent' })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(bubbleText()).toBe('7 thèmes passés. Un dernier tour : les oublis.')
    expect(pills()).toEqual(['Entretien de la voiture', 'Impôts', 'Vacances', 'Cadeaux', 'Eau'])
    expect(plain(cardButton().textContent)).toBe('Rien de tout ça')
    expect(rail()).toEqual(catalog().themes.map((theme) => `${theme.label}, fait`))
    expect(planWrites(api).map((sent) => sent.body)).toEqual([{ step: 'charges', theme: null }])
  })

  it('un brouillon repris sur les oublis : Popote dit ce que la carte propose', async () => {
    await opens()
    await screen.findByRole('region', { name: 'On oublie souvent' })
    expect(bubbleText()).toBe('Les oublis fréquents. Surtout ce qui tombe une fois par an.')
  })

  it('poser un oubli : il part dans son thème, reste dans la carte, coché, et le bouton dit « C’est tout »', async () => {
    const { api, user } = await opens()
    await user.click(within(await screen.findByRole('region', { name: 'On oublie souvent' })).getByRole('button', { name: 'Taxe foncière' }))
    expect((within(line('Taxe foncière')).getByRole('radio', { name: 'Par an' }) as HTMLInputElement).checked).toBe(true)
    await user.type(within(line('Taxe foncière')).getByRole('textbox', { name: 'Combien\u202f?' }), '900')
    await user.click(within(line('Taxe foncière')).getByRole('radio', { name: 'oct.' }))
    await user.click(within(line('Taxe foncière')).getByRole('button', { name: 'À moi' }))
    const checked = await within(forgottenCard()).findByRole('button', { name: named('Taxe foncière 75 €, à toi, cochée') })
    await waitFor(() => expect(document.activeElement).toBe(checked))
    expect(plain(cardButton().textContent)).toBe('C’est tout')
    // « Mis de côté » ne se dit que d'une charge à deux, gardée sur le compte joint (§ 5.3).
    await waitFor(() => expect(bubbleText()).toBe('75 € par mois à prévoir. Autre chose ?'))
    expect(api.sent.find((sent) => sent.path === '/budget/charges')?.body).toMatchObject({
      code: 'property_tax',
      label: 'Taxe foncière',
      theme: 1,
      amount: euros(90_000),
      period: 'year',
      due_month: 10,
      scope: 'seat',
      owner_seat_id: SAM_SEAT,
    })
    // Relu, le brouillon ne la propose plus : elle reste là où elle était, cochée, une seule fois.
    await waitFor(() => expect(api.draft.forgotten.map((forgotten) => forgotten.code)).not.toContain('property_tax'))
    await waitFor(() => expect(pills()).toEqual(['Taxe foncière 75 €, à toi, cochée', 'Entretien de la voiture', 'Impôts', 'Vacances', 'Cadeaux', 'Eau']))
  })

  it('un oubli à deux qui ne tombe pas chaque mois : Popote dit ce qu’elle met de côté ; par mois, ou retiré, elle redit la carte', async () => {
    const { user } = await opens()
    await user.click(within(await screen.findByRole('region', { name: 'On oublie souvent' })).getByRole('button', { name: 'Vacances' }))
    await user.type(within(line('Vacances')).getByRole('textbox', { name: 'Combien\u202f?' }), '1000')
    await user.click(within(line('Vacances')).getByRole('radio', { name: 'juil.' }))
    await user.click(within(line('Vacances')).getByRole('button', { name: 'À deux' }))
    await within(forgottenCard()).findByRole('button', { name: named('Vacances 83,34 €, à deux, cochée') })
    await waitFor(() => expect(bubbleText()).toBe('83,34 € par mois mis de côté. Autre chose ?'))

    await user.click(within(forgottenCard()).getByRole('button', { name: named('Vacances 83,34 €, à deux, cochée') }))
    await user.click(within(line('Vacances')).getByRole('button', { name: 'Retirer' }))
    await within(forgottenCard()).findByRole('button', { name: 'Vacances' })
    expect(bubbleText()).toBe('Les oublis fréquents. Surtout ce qui tombe une fois par an.')

    await user.click(within(forgottenCard()).getByRole('button', { name: 'Cadeaux' }))
    await user.click(within(line('Cadeaux')).getByRole('radio', { name: 'Par mois' }))
    await user.type(within(line('Cadeaux')).getByRole('textbox', { name: 'Combien\u202f?' }), '40')
    await user.click(within(line('Cadeaux')).getByRole('button', { name: 'À deux' }))
    await within(forgottenCard()).findByRole('button', { name: named('Cadeaux 40 €, à deux, cochée') })
    expect(bubbleText()).toBe('Les oublis fréquents. Surtout ce qui tombe une fois par an.')
  })

  it('la bulle d’un oubli posé ne se dit qu’une fois : revenu d’un thème passé, Popote redit la carte', async () => {
    const { user } = await opens()
    await user.click(within(await screen.findByRole('region', { name: 'On oublie souvent' })).getByRole('button', { name: 'Vacances' }))
    await user.type(within(line('Vacances')).getByRole('textbox', { name: 'Combien\u202f?' }), '1000')
    await user.click(within(line('Vacances')).getByRole('radio', { name: 'juil.' }))
    await user.click(within(line('Vacances')).getByRole('button', { name: 'À deux' }))
    await waitFor(() => expect(bubbleText()).toBe('83,34 € par mois mis de côté. Autre chose ?'))

    await user.click(screen.getByRole('button', { name: 'Enfants et animaux, fait' }))
    await user.click(within(await screen.findByRole('region', { name: 'Enfants et animaux' })).getByRole('button', { name: /^(Rien ici|C’est tout)$/ }))
    await screen.findByRole('region', { name: 'On oublie souvent' })
    expect(bubbleText()).toBe('Les oublis fréquents. Surtout ce qui tombe une fois par an.')
  })

  it('« Rien de tout ça » montre le récapitulatif sans rien écrire', async () => {
    const { api } = await summary()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'À deux' })))
    expect(screen.queryByRole('region', { name: 'On oublie souvent' })).toBeNull()
    expect(bubbleText()).toBe('Voilà votre budget. Tout est juste ?')
    expect(api.sent).toEqual([])
  })

  it('n’a aucune faute d’accessibilité détectable', async () => {
    const { container } = await opens()
    await screen.findByRole('region', { name: 'On oublie souvent' })
    expect(await verifieAxe(container)).toEqual([])
  })
})

describe('« Poser le budget » : le récapitulatif', () => {
  it('un ticket « À deux » : le total par mois de l’API, chaque charge avec sa périodicité ; puis une ligne par personne qui a des charges à elle', async () => {
    await summary()
    expect(plain(ticket().textContent)).toBe('À deux 140 € par mois Électricité 60 € par mois Copropriété 240 € par trimestre')
    expect(people()).toEqual(['À toi 2 charges 470 € par mois', 'À Léa 1 charge 300 € par mois'])
  })

  it('sans charge à elle, une personne n’a pas de ligne', async () => {
    await summary(doneDraft({ charges: said.filter((one) => one.owner_seat_id !== LEA_SEAT) }))
    expect(people()).toEqual(['À toi 2 charges 470 € par mois'])
  })

  it('« Modifier » rouvre les thèmes sans rien écrire ; leur bouton ramène aux oublis, puis au récapitulatif', async () => {
    const { api, user } = await summary()
    await user.click(screen.getByRole('button', { name: 'Modifier' }))
    await screen.findByRole('heading', { level: 2, name: 'Logement' })
    expect(rail()[0]).toBe('Logement, fait')
    for (let theme = 1; theme <= 7; theme++) await user.click(screen.getByRole('button', { name: /^(Rien ici|C’est tout|Rien d’autre)$/ }))
    await user.click(within(await screen.findByRole('region', { name: 'On oublie souvent' })).getByRole('button', { name: 'Rien de tout ça' }))
    await screen.findByRole('region', { name: 'À deux' })
    expect(api.sent).toEqual([])
  })

  it('« C’est tout bon » n’enregistre qu’une fois, même touché deux fois : tampon « Validé », confettis, et Popote dit le total', async () => {
    const { api, user } = await summary()
    const flew = watchConfetti()
    await user.dblClick(allGood())
    await waitFor(() => expect(steps()).toEqual(['Revenus, faite', 'Charges, faite', 'Partage, en cours', 'Banque']))
    expect(planWrites(api)).toEqual([{ method: 'PATCH', path: '/budget/plan', ifMatch: '"v5"', key: KEY, body: { step: 'share', theme: null } }])
    expect(within(ticket()).getByText('Validé').classList.contains('tampon')).toBe(true)
    await waitFor(() => expect(flew()).toBe(true))
    expect(bubbleText()).toBe('140 € par mois. Reste à voir qui verse quoi.')
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'À deux' })))
    expect(screen.queryByRole('button', { name: 'C’est tout bon' })).toBeNull()
  })

  it('en mouvement réduit : le tampon, sans confettis', async () => {
    const { user } = await summary(doneDraft(), { reduced: true })
    await user.click(allGood())
    await within(ticket()).findByText('Validé')
    expect(document.querySelector('[data-confettis]')).toBeNull()
  })

  it('aucune charge à deux : « C’est tout bon » est en pause, et Popote dit pourquoi', async () => {
    const { api, user } = await summary(doneDraft({ charges: said.filter((one) => one.scope === 'seat') }))
    expect(bubbleText()).toBe('Aucune charge à deux. Sans elle, pas de virement à calculer.')
    expect(allGood().getAttribute('aria-disabled')).toBe('true')
    await user.click(allGood())
    expect(api.sent).toEqual([])
  })

  it('un récapitulatif périmé est réaffiché, à jour, avant « C’est tout bon » : rien n’est validé sans le revoir', async () => {
    const { api, user } = await summary()
    // Léa ajoute l'internet pendant que Sam relit : la version du brouillon avance.
    const internet = charge({ id: '00000000-0000-4000-8000-0000000000e7', label: 'Internet', code: 'internet', amount: euros(3_000) })
    api.draft = { ...api.draft, plan_version: 6, charges: [...api.draft.charges, internet] }
    await user.click(allGood())
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
    expect(plain(ticket().textContent)).toBe('À deux 170 € par mois Électricité 60 € par mois Copropriété 240 € par trimestre Internet 30 € par mois')
    expect(steps()[2]).toBe('Partage')
    await user.click(allGood())
    await waitFor(() => expect(bubbleText()).toBe('170 € par mois. Reste à voir qui verse quoi.'))
    expect(planWrites(api).map((sent) => sent.ifMatch)).toEqual(['"v5"', '"v6"'])
  })

  it('validé par l’autre après son changement, le récapitulatif périmé se réaffiche à jour : ni tampon ni fête avant de le revoir', async () => {
    const { api, user } = await summary()
    const flew = watchConfetti()
    const stamped = watchFor('.tampon')
    // Léa ajoute l'internet puis touche « C'est tout bon » pendant que Sam relit l'ancien récapitulatif.
    const internet = charge({ id: '00000000-0000-4000-8000-0000000000e7', label: 'Internet', code: 'internet', amount: euros(3_000) })
    api.draft = { ...api.draft, plan_version: 6, step: 'share', theme: null, charges: [...api.draft.charges, internet] }
    await user.click(allGood())
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
    expect(plain(ticket().textContent)).toBe('À deux 170 € par mois Électricité 60 € par mois Copropriété 240 € par trimestre Internet 30 € par mois')
    expect(steps()).toEqual(['Revenus, faite', 'Charges, en cours', 'Partage', 'Banque'])
    expect(stamped()).toBe(false)
    expect(flew()).toBe(false)
    await user.click(allGood())
    await within(ticket()).findByText('Validé')
    await waitFor(() => expect(flew()).toBe(true))
    expect(bubbleText()).toBe('170 € par mois. Reste à voir qui verse quoi.')
    expect(steps()[2]).toBe('Partage, en cours')
    expect(planWrites(api).map((sent) => sent.ifMatch)).toEqual(['"v5"', '"v6"'])
  })

  it('refusé par l’API : « Pas noté. », et « Réessayer » rejoue la même écriture, avec sa clé', async () => {
    const { api, user } = await summary()
    serveur.use(
      http.patch(
        `${API}/budget/plan`,
        async ({ request }) => {
          api.sent.push({ method: 'PATCH', path: '/budget/plan', ifMatch: request.headers.get('If-Match'), key: request.headers.get('Idempotency-Key'), body: await request.json() })
          return HttpResponse.json(
            { type: 'about:blank', title: 'Panne', status: 500, detail: 'Panne.', instance: 'r4', code: 'erreur_interne' },
            { status: 500, headers: { 'Content-Type': 'application/problem+json' } },
          )
        },
        { once: true },
      ),
    )
    await user.click(allGood())
    await screen.findByText('Pas noté.')
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await within(ticket()).findByText('Validé')
    const [first, second] = planWrites(api)
    expect(second?.key).toBe(first?.key)
    expect(planWrites(api)).toHaveLength(2)
  })

  it('fermer avant « C’est tout bon » ne pose rien : on revient aux oublis', async () => {
    const { api, unmount } = await summary()
    unmount()
    expect(api.sent).toEqual([])
    await opens(api.draft)
    expect(await screen.findByRole('region', { name: 'On oublie souvent' })).toBeTruthy()
  })

  it('n’a aucune faute d’accessibilité détectable, avant et après « C’est tout bon »', async () => {
    const { container, user } = await summary()
    expect(await verifieAxe(container)).toEqual([])
    await user.click(allGood())
    await within(ticket()).findByText('Validé')
    expect(await verifieAxe(container)).toEqual([])
  })
})
