import { onlineManager } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Charge, Setup } from '../../api/ressources/budget-setup'
import { verifieAxe } from '../../test/axe'
import { catalog, charge, chargesDraft, euros, forgottenList, LEA_SEAT, partnerSeat, SAM_SEAT, seat, tonesIn } from '../../test/budget'
import { API, bubbleText, fakeDraft, mount, plain, SAM, type Sent } from '../../test/budget-setup'

// La deuxième étape de « Poser le budget » (spec du monde Budget, § 5.2) : les sept thèmes, leurs pastilles, la ligne ouverte et les
// compteurs, contre le faux brouillon qui tient les charges comme l'API (identité, `already_exists`, `409 charge_existe`, `412`).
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

const KEY = expect.stringMatching(/^"[0-9a-f-]{36}"$/)
const UUID = expect.stringMatching(/^[0-9a-f-]{36}$/)

// Un nom qui porte un montant écrit par `Intl` (espaces insécables) : comparé à plat. jsdom espace aussi chaque morceau d'un nom
// tiré du contenu (« 60 € , à deux ») : la virgule est recollée.
const flat = (text: string | null) => plain(text).replace(/ ,/g, ',')
const named = (text: string) => (name: string) => flat(name) === text
const card = () => screen.getByRole('region', { name: (name) => catalog().themes.some((theme) => theme.label === name) })
const pill = (name: string) => within(card()).getByRole('button', { name: named(name) })
const pills = () =>
  within(card())
    .getAllByRole('button')
    .filter((button) => button.hasAttribute('aria-expanded'))
    .map((button) => {
      const said = button.cloneNode(true) as HTMLElement
      said.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove())
      return flat(said.textContent)
    })
const cardButton = () => within(card()).getByRole('button', { name: /^(Rien ici|C’est tout|Rien d’autre)$/ })
const line = (name: string) => within(card()).getByRole('group', { name })
const amount = (name: string) => within(line(name)).getByRole('textbox', { name: 'Combien\u202f?' })
const totals = () => plain(screen.getByRole('region', { name: 'Les compteurs' }).textContent)
const rail = () => within(screen.getByRole('list', { name: 'Les thèmes' })).getAllByRole('listitem').map((item) => plain(item.textContent))
const charges = (api: { sent: Sent[] }) => api.sent.filter((sent) => sent.path.startsWith('/budget/charges'))
const dueGroup = (name: string) => within(line(name)).getByRole('group', { name: 'Elle tombe quand, la prochaine fois\u202f?' })
const dueMonths = (name: string) => within(dueGroup(name)).getAllByRole('radio').map((radio) => radio.parentElement?.textContent)
const dueChosen = (name: string) => within(dueGroup(name)).queryByRole('radio', { checked: true })?.parentElement?.textContent ?? null

async function opens(draft: Setup = chargesDraft()) {
  const api = fakeDraft(serveur, draft)
  const user = userEvent.setup()
  const rendu = mount()
  await screen.findByRole('list', { name: 'Les thèmes' }, { timeout: 4000 })
  await waitFor(() => expect(cardButton()).toBeTruthy())
  return { api, user, ...rendu }
}

// Ouvre la pastille, tape le montant et choisit à qui : la charge part.
async function says(user: ReturnType<typeof userEvent.setup>, name: string, typed: string, whose: 'À deux' | 'À moi' | 'À Léa') {
  await user.click(pill(name))
  await user.type(amount(name), typed)
  await user.click(within(line(name)).getByRole('button', { name: whose }))
}

describe('« Poser le budget » : les charges, un thème à la fois', () => {
  it('chaque thème : sa carte, ses pastilles rendues par l’API, ce que Popote dit ; « Rien ici » passe au suivant, jusqu’aux oublis', async () => {
    const { api, user } = await opens()
    const bubbles = [
      'Le logement. Touche ce que vous payez, ou dis-le-moi.',
      'Les crédits.',
      'La voiture.',
      'Manger. Courses, restos, à emporter…',
      'Les abonnements. Téléphone, sport, écrans…',
      'Santé et loisirs. Mutuelle, sorties, vacances…',
      'Enfants, animaux ? Rien chez vous : passe.',
    ]
    for (const theme of catalog().themes) {
      const heading = await screen.findByRole('heading', { level: 2, name: theme.label })
      // Le focus suit le thème qu'on vient d'ouvrir, pas le premier, ouvert en arrivant.
      expect(theme.number === 1 || document.activeElement === heading).toBe(true)
      expect(bubbleText()).toBe(bubbles[theme.number - 1])
      expect(pills()).toEqual(theme.pastilles.map((pastille) => pastille.label))
      expect(rail()[theme.number - 1]).toBe(`${theme.label}, en cours`)
      expect(rail().slice(0, theme.number - 1).every((item) => item.endsWith(', fait'))).toBe(true)
      expect(plain(cardButton().textContent)).toBe('Rien ici')
      await user.click(cardButton())
      await waitFor(() => expect(api.draft.theme).toBe(theme.number === 7 ? null : theme.number + 1))
    }
    await waitFor(() => expect(bubbleText()).toBe('7 thèmes passés. Un dernier tour : les oublis.'))
    expect(rail()).toEqual(catalog().themes.map((theme) => `${theme.label}, fait`))
    // L'étape ne change pas la version du brouillon : chaque avancée part sur celle qu'on a lue.
    expect(api.sent.map(({ method, path, ifMatch, key, body }) => ({ method, path, ifMatch, key, body }))).toEqual(
      [2, 3, 4, 5, 6, 7, null].map((theme) => ({ method: 'PATCH', path: '/budget/plan', ifMatch: '"v5"', key: KEY, body: { step: 'charges', theme } })),
    )
  })

  it('« Enfants, animaux ? » sans « Rien chez vous » quand le foyer y a déjà dit une charge', async () => {
    await opens(chargesDraft({ theme: 7, charges: [charge({ label: 'Croquettes', code: 'pet_food', theme: 7, nature: 'post' })] }))
    expect(bubbleText()).toBe('Enfants, animaux ?')
  })

  it('toucher une pastille ouvre la ligne ; un montant et « À deux » la cochent, et les compteurs sont ceux de l’API', async () => {
    const { api, user } = await opens()
    expect(totals()).toBe('À deux, par mois 0 € À toi, par mois 0 €')
    await says(user, 'Électricité', '60', 'À deux')
    const checked = await within(card()).findByRole('button', { name: named('Électricité 60 €, à deux, cochée') })
    expect(screen.queryByRole('group', { name: 'Électricité' })).toBeNull()
    expect(document.activeElement).toBe(checked)
    expect([...checked.querySelectorAll('.avatar')].map((avatar) => avatar.textContent)).toEqual(['S', 'L'])
    expect(plain(cardButton().textContent)).toBe('C’est tout')
    await waitFor(() => expect(totals()).toBe('À deux, par mois 60 € À toi, par mois 0 €'))
    expect(charges(api)).toEqual([
      {
        method: 'POST',
        path: '/budget/charges',
        ifMatch: null,
        key: KEY,
        body: { id: UUID, scope: 'shared', owner_seat_id: null, label: 'Électricité', code: 'electricity', theme: 1, amount: euros(6_000), period: 'month', nature: 'fixed', from_forgotten: false },
      },
    ])
  })

  it('après un thème, Popote dit combien de charges sont notées et ce que pèse par mois chacune qui ne tombe pas chaque mois', async () => {
    const { user } = await opens()
    await says(user, 'Électricité', '60', 'À deux')
    await user.click(pill('Copropriété'))
    await user.type(amount('Copropriété'), '241')
    await user.click(within(line('Copropriété')).getByRole('radio', { name: 'janv.' }))
    await user.click(within(line('Copropriété')).getByRole('button', { name: 'À deux' }))
    await user.click(pill('Taxe foncière'))
    await user.type(amount('Taxe foncière'), '900')
    await user.click(within(line('Taxe foncière')).getByRole('radio', { name: 'oct.' }))
    await user.click(within(line('Taxe foncière')).getByRole('button', { name: 'À moi' }))
    await within(card()).findByRole('button', { name: named('Taxe foncière 75 €, à toi, cochée') })
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    // Le thème qui s'ouvre se nomme après ce qui vient d'être noté (§ 5.2).
    await waitFor(() => expect(bubbleText()).toBe('3 de notées. Copropriété : je compte 80,34 € par mois. Taxe foncière : je compte 75 € par mois. Les crédits.'))

    // Revenir au thème passé, puis au thème en cours : ce qui a été noté est dit, chacun dit ce qu'il dit d'habitude.
    await user.click(screen.getByRole('button', { name: 'Logement, fait' }))
    await screen.findByRole('heading', { level: 2, name: 'Logement' })
    expect(bubbleText()).toBe('Le logement. Touche ce que vous payez, ou dis-le-moi.')
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    expect(bubbleText()).toBe('Les crédits.')
  })

  it('après un thème d’une seule charge par an : « 1 de notée. »', async () => {
    const { user } = await opens()
    await user.click(pill('Taxe foncière'))
    await user.type(amount('Taxe foncière'), '900')
    await user.click(within(line('Taxe foncière')).getByRole('radio', { name: 'oct.' }))
    await user.click(within(line('Taxe foncière')).getByRole('button', { name: 'À deux' }))
    await within(card()).findByRole('button', { name: named('Taxe foncière 75 €, à deux, cochée') })
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    await waitFor(() => expect(bubbleText()).toBe('1 de notée. Taxe foncière : je compte 75 € par mois. Les crédits.'))
  })

  it('après le dernier thème aussi, Popote dit ce que pèse par mois une charge qui ne tombe pas chaque mois, puis les oublis', async () => {
    const vet = charge({ id: '00000000-0000-4000-8000-0000000000e2', label: 'Vétérinaire', code: 'vet', theme: 7, amount: euros(30_000), period: 'year', due_month: 4, nature: 'post', scope: 'seat', owner_seat_id: LEA_SEAT })
    const croquettes = charge({ label: 'Croquettes', code: 'pet_food', theme: 7, nature: 'post' })
    const { user } = await opens(chargesDraft({ theme: 7, charges: [vet, croquettes] }))
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'On oublie souvent' })
    await waitFor(() => expect(bubbleText()).toBe('2 de notées. Vétérinaire : je compte 25 € par mois. 7 thèmes passés. Un dernier tour : les oublis.'))

    // Revenu aux oublis après un détour, Popote ne redit que l'étape.
    await user.click(screen.getByRole('button', { name: 'Enfants et animaux, fait' }))
    await screen.findByRole('heading', { level: 2, name: 'Enfants et animaux' })
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'On oublie souvent' })
    expect(bubbleText()).toBe('7 thèmes passés. Un dernier tour : les oublis.')
  })

  it('après un thème aux seules charges par mois, rien à convertir : Popote ouvre le thème suivant', async () => {
    const { user } = await opens(chargesDraft({ charges: [charge()] }))
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    expect(bubbleText()).toBe('Les crédits.')
  })

  it('« C’est tout » passe au thème suivant, comme « Rien ici »', async () => {
    const { api, user } = await opens(chargesDraft({ charges: [charge()] }))
    expect(plain(cardButton().textContent)).toBe('C’est tout')
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    expect(api.draft.theme).toBe(2)
  })

  it.each(['0', '-5', '100 000', '99 999,01', 'soixante'])('un montant refusé (%s) ne coche rien et le champ le dit', async (typed) => {
    const { api, user } = await opens()
    await says(user, 'Électricité', typed, 'À deux')
    expect((await within(line('Électricité')).findByRole('alert')).textContent).toBe('Un montant de 0,01 à 99 999 €.')
    expect(amount('Électricité').getAttribute('aria-invalid')).toBe('true')
    expect(charges(api)).toEqual([])
  })

  it.each([
    ['après un point', '78.40', 'Écris les centimes après une virgule\u202f: 78,40.'],
    ['de trop', '12,345', 'Deux chiffres après la virgule, au plus.'],
  ])('un montant aux centimes %s (%s) : le champ dit comment l’écrire, et rien ne part', async (_case, typed, error) => {
    const { api, user } = await opens()
    await says(user, 'Électricité', typed, 'À deux')
    expect((await within(line('Électricité')).findByRole('alert')).textContent).toBe(error)
    expect(charges(api)).toEqual([])
  })

  it('accepte 0,01 € et 99 999 €', async () => {
    const { api, user } = await opens()
    await says(user, 'Électricité', '0,01', 'À deux')
    await within(card()).findByRole('button', { name: named('Électricité 0,01 €, à deux, cochée') })
    await says(user, 'Gaz', '99 999', 'À moi')
    await within(card()).findByRole('button', { name: named('Gaz 99 999 €, à toi, cochée') })
    expect(charges(api).map((sent) => (sent.body as { amount: unknown }).amount)).toEqual([euros(1), euros(9_999_900)])
  })

  it('sans choix « à deux », « à moi » ou « à Léa » : rien n’est coché, Popote demande', async () => {
    const { api, user } = await opens()
    await user.click(pill('Électricité'))
    const owners = within(line('Électricité')).getAllByRole('button', { name: /^À / })
    expect(owners.map((owner) => [owner.textContent, owner.getAttribute('aria-pressed')])).toEqual([
      ['À deux', 'false'],
      ['À moi', 'false'],
      ['À Léa', 'false'],
    ])
    await user.type(amount('Électricité'), '60{Enter}')
    expect((await within(line('Électricité')).findByRole('alert')).textContent).toBe('C’est à deux, à toi, ou à Léa\u202f?')
    expect(charges(api)).toEqual([])
    expect(pills()).toContain('Électricité')
  })

  // Le bouton de la carte passe au thème suivant : une saisie de la ligne ouverte qui n'est pas notée se perdrait en silence.
  describe('le bouton de la carte, une ligne ouverte', () => {
    it('un montant tapé sans « à qui » : le thème ne passe pas, Popote demande à qui et le focus va au premier choix', async () => {
      const { api, user } = await opens()
      await user.click(pill('Électricité'))
      await user.type(amount('Électricité'), '64,90')
      await user.click(cardButton())
      expect((await within(line('Électricité')).findByRole('alert')).textContent).toBe('C’est à deux, à toi, ou à Léa\u202f?')
      const shared = within(line('Électricité')).getByRole('button', { name: 'À deux' })
      expect(document.activeElement).toBe(shared)
      expect(screen.getByRole('heading', { level: 2, name: 'Logement' })).toBeTruthy()
      expect(api.sent).toEqual([])

      await user.keyboard('{Enter}')
      await within(card()).findByRole('button', { name: named('Électricité 64,90 €, à deux, cochée') })
      await user.click(cardButton())
      await screen.findByRole('heading', { level: 2, name: 'Crédits' })
      expect(api.sent.map(({ method, path }) => `${method} ${path}`)).toEqual(['POST /budget/charges', 'PATCH /budget/plan'])
    })

    it('ouverte sans rien de tapé, elle ne retient rien : le thème passe', async () => {
      const { api, user } = await opens()
      await user.click(pill('Électricité'))
      await user.click(cardButton())
      await screen.findByRole('heading', { level: 2, name: 'Crédits' })
      expect(charges(api)).toEqual([])
    })

    it('une charge rouverte et corrigée sans « Entrée » : la correction est notée, et le thème ne passe qu’au geste suivant', async () => {
      const { api, user } = await opens(chargesDraft({ charges: [charge()] }))
      await user.click(pill('Électricité 60 €, à deux, cochée'))
      await user.clear(amount('Électricité'))
      await user.type(amount('Électricité'), '62,50')
      await user.click(cardButton())
      await within(card()).findByRole('button', { name: named('Électricité 62,50 €, à deux, cochée') })
      expect(screen.getByRole('heading', { level: 2, name: 'Logement' })).toBeTruthy()
      expect(charges(api)).toEqual([{ method: 'PATCH', path: `/budget/charges/${charge().id}`, ifMatch: '"v1"', key: KEY, body: { amount: euros(6_250) } }])

      await user.click(cardButton())
      await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    })

    it('rouverte sans rien changer, elle ne retient rien : le thème passe', async () => {
      const { api, user } = await opens(chargesDraft({ charges: [charge()] }))
      await user.click(pill('Électricité 60 €, à deux, cochée'))
      await user.click(cardButton())
      await screen.findByRole('heading', { level: 2, name: 'Crédits' })
      expect(charges(api)).toEqual([])
    })

    it('refusée par l’API : le bouton de la carte la rejoue avec sa clé au lieu de passer', async () => {
      const { api, user } = await opens()
      serveur.use(
        http.post(
          `${API}/budget/charges`,
          async ({ request }) => {
            api.sent.push({ method: 'POST', path: '/budget/charges', ifMatch: null, key: request.headers.get('Idempotency-Key'), body: await request.json() })
            return HttpResponse.json({ type: 'about:blank', title: 'Panne', status: 500, detail: 'Panne.', instance: 'r7', code: 'erreur_interne' }, { status: 500, headers: { 'Content-Type': 'application/problem+json' } })
          },
          { once: true },
        ),
      )
      await says(user, 'Électricité', '60', 'À deux')
      await waitFor(() => expect(within(line('Électricité')).getAllByRole('status').map((status) => plain(status.textContent))).toContain('Pas noté.'))
      await user.click(cardButton())
      await within(card()).findByRole('button', { name: named('Électricité 60 €, à deux, cochée') })
      expect(screen.getByRole('heading', { level: 2, name: 'Logement' })).toBeTruthy()
      const posts = charges(api)
      expect(posts).toHaveLength(2)
      expect(posts[1]?.key).toBe(posts[0]?.key)
      expect(api.draft.theme).toBe(1)
    })

    it('parmi les oublis aussi, un montant tapé sans « à qui » ne mène pas au récapitulatif', async () => {
      const api = fakeDraft(serveur, chargesDraft({ theme: null, forgotten: forgottenList() }))
      const user = userEvent.setup()
      mount()
      await screen.findByRole('heading', { level: 2, name: 'On oublie souvent' }, { timeout: 4000 })
      const forgotten = () => screen.getByRole('region', { name: 'On oublie souvent' })
      await user.click(within(forgotten()).getByRole('button', { name: 'Impôts' }))
      await user.type(within(within(forgotten()).getByRole('group', { name: 'Impôts' })).getByRole('textbox', { name: 'Combien\u202f?' }), '20')
      await user.click(within(forgotten()).getByRole('button', { name: 'Rien de tout ça' }))
      // Impôts tombe une fois l'an : la ligne demande aussi son mois.
      const alerts = await within(forgotten()).findAllByRole('alert')
      expect(alerts.map((alert) => alert.textContent)).toEqual(['Le mois, d’abord.', 'C’est à deux, à toi, ou à Léa\u202f?'])
      expect(screen.getByRole('heading', { level: 2, name: 'On oublie souvent' })).toBeTruthy()
      expect(api.sent).toEqual([])
    })
  })

  it('par trimestre ou par an, la ligne demande l’échéance ; le compteur par mois est celui de l’API', async () => {
    const { api, user } = await opens()
    await user.click(pill('Copropriété'))
    const period = within(line('Copropriété')).getByRole('group', { name: 'Tous les combien\u202f?' })
    expect((within(period).getByRole('radio', { name: 'Par trimestre' }) as HTMLInputElement).checked).toBe(true)
    const due = dueGroup('Copropriété')
    await user.type(amount('Copropriété'), '241')
    await user.click(within(line('Copropriété')).getByRole('button', { name: 'À deux' }))
    expect((await within(line('Copropriété')).findByRole('alert')).textContent).toBe('Le mois, d’abord.')
    expect(charges(api)).toEqual([])
    await user.click(within(due).getByRole('radio', { name: 'janv.' }))
    await user.click(within(line('Copropriété')).getByRole('button', { name: 'À deux' }))
    // La pastille dit ce que la charge pèse par mois, que l'API arrondit au centime supérieur : 241 € par trimestre, 80,34 €.
    await within(card()).findByRole('button', { name: named('Copropriété 80,34 €, à deux, cochée') })
    await waitFor(() => expect(totals()).toBe('À deux, par mois 80,34 € À toi, par mois 0 €'))

    // Une pastille par mois qu'on passe à « Par an » demande aussi son mois.
    await user.click(pill('Électricité'))
    expect(within(line('Électricité')).queryByRole('group', { name: 'Elle tombe quand, la prochaine fois ?' })).toBeNull()
    await user.click(within(line('Électricité')).getByRole('radio', { name: 'Par an' }))
    await user.type(amount('Électricité'), '720')
    await user.click(within(line('Électricité')).getByRole('radio', { name: 'oct.' }))
    await user.click(within(line('Électricité')).getByRole('button', { name: 'À moi' }))
    await within(card()).findByRole('button', { name: named('Électricité 60 €, à toi, cochée') })
    await waitFor(() => expect(totals()).toBe('À deux, par mois 80,34 € À toi, par mois 60 €'))
    expect(charges(api).map((sent) => sent.body)).toMatchObject([
      { code: 'condo', amount: euros(24_100), period: 'quarter', due_month: 1 },
      { code: 'electricity', amount: euros(72_000), period: 'year', due_month: 10, scope: 'seat', owner_seat_id: SAM_SEAT },
    ])
  })

  // Le brouillon est en décembre : la prochaine d'une charge par trimestre tombe ce mois-ci ou l'un des deux suivants, jamais plus
  // loin (« avr. » choisi en décembre se lirait janvier : la même place dans le trimestre).
  it('par trimestre, la prochaine se choisit parmi le mois du foyer (l’API) et les deux suivants ; par an, les douze à partir de lui', async () => {
    const { user } = await opens()
    await user.click(pill('Copropriété'))
    expect(dueMonths('Copropriété')).toEqual(['déc.', 'janv.', 'févr.'])
    await user.click(within(line('Copropriété')).getByRole('radio', { name: 'Par an' }))
    expect(dueMonths('Copropriété')).toEqual(['déc.', 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.'])
  })

  it('les mois proposés partent du mois que rend l’API, pas de l’horloge de l’appareil', async () => {
    const { user } = await opens(chargesDraft({ month: '2027-05' }))
    await user.click(pill('Copropriété'))
    expect(dueMonths('Copropriété')).toEqual(['mai', 'juin', 'juil.'])
  })

  it('rouverte, une charge par trimestre montre sa prochaine dans les trois mois, et ne réécrit pas son mois si rien ne change', async () => {
    const condo = charge({ label: 'Copropriété', code: 'condo', amount: euros(24_100), period: 'quarter', due_month: 4 })
    const { api, user } = await opens(chargesDraft({ charges: [condo] }))
    await user.click(pill('Copropriété 80,34 €, à deux, cochée'))
    expect(dueChosen('Copropriété')).toBe('janv.')
    await user.type(amount('Copropriété'), '{Enter}')
    await waitFor(() => expect(within(card()).queryByRole('group', { name: 'Copropriété' })).toBeNull())
    expect(charges(api)).toEqual([])

    await user.click(pill('Copropriété 80,34 €, à deux, cochée'))
    await user.click(within(dueGroup('Copropriété')).getByRole('radio', { name: 'févr.' }))
    await user.type(amount('Copropriété'), '{Enter}')
    await waitFor(() => expect(charges(api)).toHaveLength(1))
    expect(charges(api)[0]?.body).toEqual({ due_month: 2 })
  })

  it('passée de par an à par trimestre, la prochaine reste à sa place dans le trimestre, et le mois part avec la périodicité', async () => {
    const insurance = charge({ label: 'Copropriété', code: 'condo', amount: euros(72_000), period: 'year', due_month: 7 })
    const { api, user } = await opens(chargesDraft({ charges: [insurance] }))
    await user.click(pill('Copropriété 60 €, à deux, cochée'))
    expect(dueChosen('Copropriété')).toBe('juil.')
    await user.click(within(line('Copropriété')).getByRole('radio', { name: 'Par trimestre' }))
    expect(dueChosen('Copropriété')).toBe('janv.')
    await user.type(amount('Copropriété'), '{Enter}')
    await waitFor(() => expect(charges(api)).toHaveLength(1))
    expect(charges(api)[0]?.body).toEqual({ period: 'quarter', due_month: 1 })
  })

  it('une charge « à Léa » porte son initiale et ne compte pas dans « À toi, par mois »', async () => {
    const { api, user } = await opens()
    await says(user, 'Internet', '30', 'À Léa')
    const checked = await within(card()).findByRole('button', { name: named('Internet 30 €, à Léa, cochée') })
    expect([...checked.querySelectorAll('.avatar')].map((avatar) => avatar.textContent)).toEqual(['L'])
    await waitFor(() => expect(api.draft.charges).toHaveLength(1))
    expect(totals()).toBe('À deux, par mois 0 € À toi, par mois 0 €')
    expect(charges(api)[0]?.body).toMatchObject({ scope: 'seat', owner_seat_id: LEA_SEAT })
  })

  it('les initiales d’une pastille cochée ont la couleur de chacun au foyer ; une place encore sans personne, la première libre', async () => {
    await opens(chargesDraft({ places: [seat({ income: euros(260_000), color_slot: 4 }), partnerSeat({ income: euros(140_000), color_slot: null })], charges: [charge()] }))
    expect(tonesIn(pill('Électricité 60 €, à deux, cochée'))).toEqual(['rose', 'jaune'])
  })

  it('le nom accessible d’une pastille cochée dit le montant, à qui, et qu’elle est cochée', async () => {
    await opens(
      chargesDraft({
        charges: [
          charge(),
          charge({ id: '00000000-0000-4000-8000-0000000000e2', label: 'Internet', code: 'internet', scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(3_000) }),
          charge({ id: '00000000-0000-4000-8000-0000000000e3', label: 'Eau', code: 'water', scope: 'seat', owner_seat_id: LEA_SEAT, amount: euros(12_040), period: 'quarter', due_month: 2 }),
        ],
      }),
    )
    expect(pills()).toEqual([
      'Loyer ou crédit',
      'Électricité 60 €, à deux, cochée',
      'Gaz',
      'Eau 40,14 €, à Léa, cochée',
      'Internet 30 €, à toi, cochée',
      'Assurance habitation',
      'Copropriété',
      'Taxe foncière',
    ])
  })

  it('un nom de charge contenant du HTML s’affiche tel quel', async () => {
    const label = '<img src=x onerror="alert(1)">Gaz <b>bio</b>'
    await opens(chargesDraft({ charges: [charge({ label, code: null })] }))
    expect(pills()).toContain(`${label} 60 €, à deux, cochée`)
    expect(within(card()).getByText(label)).toBeTruthy()
    expect(card().querySelector('img, b')).toBeNull()
  })

  it('revenir à un thème passé en touchant son icône, sans rien écrire ; son bouton mène au suivant, jusqu’au thème en cours', async () => {
    const { api, user } = await opens(chargesDraft({ theme: 3, charges: [charge()] }))
    expect(rail().slice(0, 4)).toEqual(['Logement, fait', 'Crédits, fait', 'Voiture et transports, en cours', 'Manger'])
    expect(within(screen.getByRole('list', { name: 'Les thèmes' })).queryByRole('button', { name: /^Manger/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Logement, fait' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Logement' })).toBe(document.activeElement)
    expect(bubbleText()).toBe('Le logement. Touche ce que vous payez, ou dis-le-moi.')
    expect(pills()).toContain('Électricité 60 €, à deux, cochée')
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Voiture et transports' })
    expect(api.sent).toEqual([])
  })

  it('toucher une pastille cochée la rouvre : la corriger envoie sa version, et seulement ce qui change', async () => {
    const { api, user } = await opens(chargesDraft({ charges: [charge()] }))
    await user.click(pill('Électricité 60 €, à deux, cochée'))
    expect(plain((amount('Électricité') as HTMLInputElement).value)).toBe('60 €')
    expect(within(line('Électricité')).getByRole('button', { name: 'À deux' }).getAttribute('aria-pressed')).toBe('true')
    await user.clear(amount('Électricité'))
    await user.type(amount('Électricité'), '62,50{Enter}')
    await within(card()).findByRole('button', { name: named('Électricité 62,50 €, à deux, cochée') })
    expect(charges(api)).toEqual([{ method: 'PATCH', path: `/budget/charges/${charge().id}`, ifMatch: '"v1"', key: KEY, body: { amount: euros(6_250) } }])
    await waitFor(() => expect(totals()).toBe('À deux, par mois 62,50 € À toi, par mois 0 €'))
  })

  it('la retirer : elle redevient une pastille vide, et le bouton redit « Rien ici »', async () => {
    const { api, user } = await opens(chargesDraft({ charges: [charge({ version: 4 })] }))
    await user.click(pill('Électricité 60 €, à deux, cochée'))
    await user.click(within(line('Électricité')).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(pills()).toContain('Électricité'))
    expect(plain(cardButton().textContent)).toBe('Rien ici')
    expect(charges(api)).toEqual([{ method: 'DELETE', path: `/budget/charges/${charge().id}`, ifMatch: '"v4"', key: null, body: null }])
    await waitFor(() => expect(totals()).toBe('À deux, par mois 0 € À toi, par mois 0 €'))
  })

  it('retirer une charge sans pastille du catalogue rend le focus au titre du thème', async () => {
    const { user } = await opens(chargesDraft({ charges: [charge({ label: 'Jardinier', code: null })] }))
    await user.click(pill('Jardinier 60 €, à deux, cochée'))
    await user.click(within(line('Jardinier')).getByRole('button', { name: 'Retirer' }))
    await waitFor(() => expect(pills()).not.toContain('Jardinier 60 €, à deux, cochée'))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: 'Logement' })))
  })

  it('la passer d’« à deux » à « à moi » : la neuve est posée et l’ancienne retirée, d’un seul appel', async () => {
    const { api, user } = await opens(chargesDraft({ charges: [charge({ version: 3 })] }))
    await user.click(pill('Électricité 60 €, à deux, cochée'))
    await user.click(within(line('Électricité')).getByRole('button', { name: 'À moi' }))
    await within(card()).findByRole('button', { name: named('Électricité 60 €, à toi, cochée') })
    expect(charges(api)).toEqual([
      {
        method: 'POST',
        path: `/budget/charges/${charge().id}/moves`,
        ifMatch: '"v3"',
        key: KEY,
        body: expect.objectContaining({ scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(6_000), code: 'electricity' }),
      },
    ])
    expect(api.draft.charges).toEqual([expect.objectContaining({ scope: 'seat', owner_seat_id: SAM_SEAT })])
    await waitFor(() => expect(totals()).toBe('À deux, par mois 0 € À toi, par mois 60 €'))
  })

  describe('une pastille déjà dite par l’autre', () => {
    const fuel = (overrides: Partial<Charge>) => charge({ label: 'Essence', code: 'fuel', theme: 3, nature: 'post', ...overrides })
    const LEA_FUEL = fuel({ id: '00000000-0000-4000-8000-0000000000f1', scope: 'seat', owner_seat_id: LEA_SEAT, amount: euros(12_000) })

    it('rouverte, la charge de Léa dit qu’« À moi » la lui reprend ; « En ajouter une autre » en pose une à soi, à côté de la sienne', async () => {
      const { api, user } = await opens(chargesDraft({ theme: 3, charges: [LEA_FUEL] }))
      await user.click(pill('Essence 120 €, à Léa, cochée'))
      expect(within(line('Essence')).getByText(/la lui reprend/).textContent).toBe('C’est celle de Léa\u202f: «\u202fÀ moi\u202f» la lui reprend.')
      await user.click(within(line('Essence')).getByRole('button', { name: 'En ajouter une autre' }))
      // Léa a déjà la sienne : la ligne neuve ne la lui propose pas, l'API y reconnaîtrait la même.
      expect(within(line('Essence')).getAllByRole('button', { name: /^À / }).map((button) => button.textContent)).toEqual(['À deux', 'À moi'])
      expect(document.activeElement).toBe(amount('Essence'))
      await user.type(amount('Essence'), '40')
      await user.click(within(line('Essence')).getByRole('button', { name: 'À moi' }))
      await within(card()).findByRole('button', { name: named('Essence 40 €, à toi, cochée') })
      expect(pills().filter((name) => name.startsWith('Essence'))).toEqual(['Essence 120 €, à Léa, cochée', 'Essence 40 €, à toi, cochée'])
      expect(charges(api).map(({ method, body }) => [method, body])).toEqual([
        ['POST', expect.objectContaining({ code: 'fuel', theme: 3, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(4_000) })],
      ])
    })

    it('dite à deux, à soi et à Léa : plus rien à ajouter, et la sienne ne dit pas qu’elle se reprend', async () => {
      const { user } = await opens(
        chargesDraft({
          theme: 3,
          charges: [fuel({ amount: euros(9_000) }), fuel({ id: '00000000-0000-4000-8000-0000000000f2', scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(3_000) }), LEA_FUEL],
        }),
      )
      await user.click(pill('Essence 30 €, à toi, cochée'))
      expect(within(line('Essence')).queryByRole('button', { name: 'En ajouter une autre' })).toBeNull()
      expect(within(line('Essence')).queryByText(/la lui reprend/)).toBeNull()
    })
  })

  it('« Loyer ou crédit » ouvert : le focus va d’abord à « Loyer, ou crédit ? », puis à la première réponse qui manque', async () => {
    const { user } = await opens()
    await user.click(pill('Loyer ou crédit'))
    const kind = within(line('Loyer ou crédit')).getByRole('group', { name: 'Loyer, ou crédit\u202f?' })
    expect(document.activeElement).toBe(within(kind).getByRole('radio', { name: 'Loyer' }))
    await user.click(within(line('Loyer ou crédit')).getByRole('button', { name: 'À deux' }))
    expect(document.activeElement).toBe(within(kind).getByRole('radio', { name: 'Loyer' }))
    await user.click(within(kind).getByRole('radio', { name: 'Crédit' }))
    await user.click(within(line('Loyer ou crédit')).getByRole('button', { name: 'À deux' }))
    expect(document.activeElement).toBe(amount('Loyer ou crédit'))
  })

  it('deux « Assurance auto » de montants différents restent deux charges, et chacune se corrige seule', async () => {
    const LEA_CAR = '00000000-0000-4000-8000-0000000000e5'
    const { api, user } = await opens(
      chargesDraft({
        theme: 3,
        charges: [
          charge({ id: '00000000-0000-4000-8000-0000000000e4', label: 'Assurance auto', code: 'car_insurance', theme: 3, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(4_500) }),
          charge({ id: LEA_CAR, label: 'Assurance auto', code: 'car_insurance', theme: 3, scope: 'seat', owner_seat_id: LEA_SEAT, amount: euros(3_800), version: 2 }),
        ],
      }),
    )
    expect(pills().filter((name) => name.startsWith('Assurance auto'))).toEqual(['Assurance auto 45 €, à toi, cochée', 'Assurance auto 38 €, à Léa, cochée'])
    await user.click(pill('Assurance auto 38 €, à Léa, cochée'))
    await user.clear(amount('Assurance auto'))
    await user.type(amount('Assurance auto'), '40')
    await user.click(within(line('Assurance auto')).getByRole('button', { name: 'À Léa' }))
    await within(card()).findByRole('button', { name: named('Assurance auto 40 €, à Léa, cochée') })
    expect(pills().filter((name) => name.startsWith('Assurance auto'))).toEqual(['Assurance auto 45 €, à toi, cochée', 'Assurance auto 40 €, à Léa, cochée'])
    expect(charges(api)).toEqual([{ method: 'PATCH', path: `/budget/charges/${LEA_CAR}`, ifMatch: '"v2"', key: KEY, body: { amount: euros(4_000) } }])
  })

  describe('à deux navigateurs', () => {
    const LEA_SAID = '00000000-0000-4000-8000-0000000000e9'

    it('la même charge ajoutée des deux côtés n’en fait qu’une', async () => {
      const { api, user } = await opens()
      api.draft = { ...api.draft, charges: [charge({ id: LEA_SAID })] }
      await says(user, 'Électricité', '60', 'À deux')
      await within(card()).findByRole('button', { name: named('Électricité 60 €, à deux, cochée') })
      await waitFor(() => expect(totals()).toBe('À deux, par mois 60 € À toi, par mois 0 €'))
      expect(pills().filter((name) => name.startsWith('Électricité'))).toHaveLength(1)
      expect(api.draft.charges).toHaveLength(1)
      expect(bubbleText()).toBe('Le logement. Touche ce que vous payez, ou dis-le-moi.')
    })

    it('Léa a posé une autre charge entre-temps : la nôtre est notée, l’écran montre aussi la sienne et Popote le dit', async () => {
      const { api, user } = await opens()
      api.draft = { ...api.draft, charges: [charge({ id: LEA_SAID, label: 'Gaz', code: 'gas', amount: euros(4_000) })] }
      await says(user, 'Électricité', '60', 'À deux')
      await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
      expect(pills()).toEqual(expect.arrayContaining(['Électricité 60 €, à deux, cochée', 'Gaz 40 €, à deux, cochée']))
      await waitFor(() => expect(totals()).toBe('À deux, par mois 100 € À toi, par mois 0 €'))
    })

    it('Léa a changé son revenu entre-temps : la charge notée, Popote le dit aussi', async () => {
      const { api, user } = await opens()
      api.draft = { ...api.draft, places: api.draft.places.map((place) => (place.is_me ? place : { ...place, income: euros(150_000) })) }
      await says(user, 'Électricité', '60', 'À deux')
      await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
    })

    it('rien d’autre n’a changé : la charge notée, Popote continue le thème', async () => {
      const { user } = await opens()
      await says(user, 'Électricité', '60', 'À deux')
      await waitFor(() => expect(totals()).toBe('À deux, par mois 60 € À toi, par mois 0 €'))
      expect(bubbleText()).toBe('Le logement. Touche ce que vous payez, ou dis-le-moi.')
    })

    it('Léa l’a dite avec un autre montant : refusée, l’écran recharge la sienne et Popote le dit', async () => {
      const { api, user } = await opens()
      api.draft = { ...api.draft, charges: [charge({ id: LEA_SAID, amount: euros(6_500) })] }
      await says(user, 'Électricité', '60', 'À deux')
      await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
      expect(pills()).toContain('Électricité 65 €, à deux, cochée')
      expect(screen.queryByRole('group', { name: 'Électricité' })).toBeNull()
      await waitFor(() => expect(totals()).toBe('À deux, par mois 65 € À toi, par mois 0 €'))
    })

    it('Léa l’a corrigée entre-temps : la correction est refusée (412), l’écran recharge et Popote le dit', async () => {
      const { api, user } = await opens(chargesDraft({ charges: [charge()] }))
      api.draft = { ...api.draft, charges: [charge({ amount: euros(7_000), version: 2 })] }
      await user.click(pill('Électricité 60 €, à deux, cochée'))
      await user.clear(amount('Électricité'))
      await user.type(amount('Électricité'), '62{Enter}')
      await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
      expect(pills()).toContain('Électricité 70 €, à deux, cochée')
      expect(charges(api).map((sent) => sent.ifMatch)).toEqual(['"v1"'])
      // Rouverte, la correction part sur la version rechargée.
      await user.click(pill('Électricité 70 €, à deux, cochée'))
      await user.clear(amount('Électricité'))
      await user.type(amount('Électricité'), '62{Enter}')
      await within(card()).findByRole('button', { name: named('Électricité 62 €, à deux, cochée') })
      expect(charges(api).map((sent) => sent.ifMatch)).toEqual(['"v1"', '"v2"'])
    })

    it('Léa l’a corrigée entre-temps, et Sam la passe à lui : rien ne change (412), elle n’est pas comptée deux fois', async () => {
      const { api, user } = await opens(chargesDraft({ charges: [charge()] }))
      api.draft = { ...api.draft, charges: [charge({ amount: euros(7_000), version: 2 })] }
      await user.click(pill('Électricité 60 €, à deux, cochée'))
      await user.click(within(line('Électricité')).getByRole('button', { name: 'À moi' }))
      await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
      expect(pills().filter((name) => name.startsWith('Électricité'))).toEqual(['Électricité 70 €, à deux, cochée'])
      expect(charges(api).map(({ method, path, ifMatch }) => [method, path, ifMatch])).toEqual([['POST', `/budget/charges/${charge().id}/moves`, '"v1"']])
      expect(api.draft.charges).toEqual([charge({ amount: euros(7_000), version: 2 })])
      await waitFor(() => expect(totals()).toBe('À deux, par mois 70 € À toi, par mois 0 €'))
    })

    it('Léa l’a retirée entre-temps : la correction est refusée (404), la pastille redevient vide', async () => {
      const { api, user } = await opens(chargesDraft({ charges: [charge()] }))
      api.draft = { ...api.draft, charges: [] }
      await user.click(pill('Électricité 60 €, à deux, cochée'))
      await user.clear(amount('Électricité'))
      await user.type(amount('Électricité'), '62{Enter}')
      await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
      expect(pills()).toContain('Électricité')
    })
  })

  it('refusée par l’API : la ligne reste ouverte sur « Pas noté. », et « Réessayer » rejoue la même clé', async () => {
    const { api, user } = await opens()
    serveur.use(
      http.post(
        `${API}/budget/charges`,
        async ({ request }) => {
          api.sent.push({ method: 'POST', path: '/budget/charges', ifMatch: null, key: request.headers.get('Idempotency-Key'), body: await request.json() })
          return HttpResponse.json({ type: 'about:blank', title: 'Panne', status: 500, detail: 'Panne.', instance: 'r6', code: 'erreur_interne' }, { status: 500, headers: { 'Content-Type': 'application/problem+json' } })
        },
        { once: true },
      ),
    )
    await says(user, 'Électricité', '60', 'À deux')
    await waitFor(() => expect(within(line('Électricité')).getAllByRole('status').map((status) => plain(status.textContent))).toContain('Pas noté.'))
    await user.click(within(line('Électricité')).getByRole('button', { name: 'Réessayer' }))
    await within(card()).findByRole('button', { name: named('Électricité 60 €, à deux, cochée') })
    const posts = charges(api)
    expect(posts).toHaveLength(2)
    expect(posts[1]?.key).toBe(posts[0]?.key)
    expect(posts[1]?.body).toEqual(posts[0]?.body)
    expect(api.draft.charges).toHaveLength(1)
  })

  it('la relecture des compteurs échoue : ils disent qu’ils ne sont pas à jour, jusqu’à la suivante', async () => {
    const { user } = await opens()
    serveur.use(http.get(`${API}/budget/setup`, () => HttpResponse.error()))
    await says(user, 'Électricité', '60', 'À deux')
    await within(card()).findByRole('button', { name: named('Électricité 60 €, à deux, cochée') })
    await waitFor(() => expect(totals()).toBe('À deux, par mois 0 € À toi, par mois 0 € Pas à jour.'))
  })

  it('ne garde rien dans le stockage du navigateur', async () => {
    const { user } = await opens()
    await says(user, 'Électricité', '60', 'À deux')
    await within(card()).findByRole('button', { name: named('Électricité 60 €, à deux, cochée') })
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })

  it('n’a aucune faute d’accessibilité détectable : pastilles cochées, ligne ouverte, erreur', async () => {
    const { container, user } = await opens(chargesDraft({ charges: [charge()] }))
    expect(await verifieAxe(container)).toEqual([])
    await user.click(pill('Copropriété'))
    await user.type(amount('Copropriété'), 'abc')
    await user.click(within(line('Copropriété')).getByRole('button', { name: 'À deux' }))
    await within(line('Copropriété')).findAllByRole('alert')
    expect(await verifieAxe(container)).toEqual([])
  })
})

// Une charge à cheval sur deux thèmes se dit une fois (§ 5.2) : elle revient dans l'autre, cochée en pointillés, comptée une fois.
describe('« Poser le budget » : la charge déjà dite ailleurs', () => {
  const CAR_LOAN = '00000000-0000-4000-8000-0000000000c1'
  const carLoan = (theme: number) => charge({ id: CAR_LOAN, label: 'Crédit auto', code: 'car_loan', theme, amount: euros(25_000) })
  const dotted = (name: string) => pill(name).classList.contains('border-dashed')

  it('le crédit auto dit dans Voiture revient dans Crédits en pointillés, compté une fois, et Popote le dit', async () => {
    const { api, user } = await opens(chargesDraft({ theme: 3, charges: [carLoan(3)] }))
    expect(pills()).toContain('Crédit auto 250 €, à deux, cochée')
    expect(dotted('Crédit auto 250 €, à deux, cochée')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Crédits, fait' }))
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    expect(pills()).toEqual(['Crédit du logement', 'Crédit auto 250 €, à deux, déjà dite dans Voiture et transports', 'Prêt étudiant', 'Prêt personnel', 'Crédit conso', 'Assurance des crédits'])
    expect(dotted('Crédit auto 250 €, à deux, déjà dite dans Voiture et transports')).toBe(true)
    expect(bubbleText()).toBe('Les crédits. Le crédit auto, je l’ai déjà.')
    expect(plain(cardButton().textContent)).toBe('Rien d’autre')
    expect(totals()).toBe('À deux, par mois 250 € À toi, par mois 0 €')
    expect(api.sent).toEqual([])
  })

  it('dans l’autre sens : dit dans Crédits, il revient dans Voiture ; « Rien d’autre » passe au thème suivant', async () => {
    const { api, user } = await opens(chargesDraft({ theme: 3, charges: [carLoan(2)] }))
    expect(pills()).toContain('Crédit auto 250 €, à deux, déjà dite dans Crédits')
    expect(bubbleText()).toBe('La voiture. Le crédit auto, je l’ai déjà.')
    expect(plain(cardButton().textContent)).toBe('Rien d’autre')
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Manger' })
    expect(api.sent.map(({ method, path, body }) => [method, path, body])).toEqual([['PATCH', '/budget/plan', { step: 'charges', theme: 4 }]])
  })

  it('une charge cochée ici l’emporte : « C’est tout », même avec une charge en pointillés', async () => {
    await opens(chargesDraft({ theme: 3, charges: [carLoan(2), charge({ id: '00000000-0000-4000-8000-0000000000c2', label: 'Essence', code: 'fuel', theme: 3, nature: 'post' })] }))
    expect(plain(cardButton().textContent)).toBe('C’est tout')
  })

  it('une pastille en pointillés se rouvre pour corriger la même charge, sans en poser une autre', async () => {
    const { api, user } = await opens(chargesDraft({ theme: 3, charges: [carLoan(2)] }))
    await user.click(pill('Crédit auto 250 €, à deux, déjà dite dans Crédits'))
    await user.clear(amount('Crédit auto'))
    await user.type(amount('Crédit auto'), '260{Enter}')
    await within(card()).findByRole('button', { name: named('Crédit auto 260 €, à deux, déjà dite dans Crédits') })
    expect(charges(api).map(({ method, path, body }) => [method, path, body])).toEqual([['PATCH', `/budget/charges/${CAR_LOAN}`, { amount: euros(26_000) }]])
    expect(api.draft.charges.map((said) => said.theme)).toEqual([2])
  })

  it('« Loyer ou crédit » demande « loyer, ou crédit ? » avant tout ; un crédit se retrouve dans Crédits : « Celui du logement, je l’ai déjà. »', async () => {
    const { api, user } = await opens()
    await user.click(pill('Loyer ou crédit'))
    const kind = within(line('Loyer ou crédit')).getByRole('group', { name: 'Loyer, ou crédit\u202f?' })
    expect(within(kind).getAllByRole('radio').map((radio) => [radio.getAttribute('value'), (radio as HTMLInputElement).checked])).toEqual([
      ['rent', false],
      ['credit', false],
    ])
    await user.type(amount('Loyer ou crédit'), '450')
    await user.click(within(line('Loyer ou crédit')).getByRole('button', { name: 'À moi' }))
    expect(within(line('Loyer ou crédit')).getByRole('alert').textContent).toBe('Loyer, ou crédit, d’abord.')
    expect(charges(api)).toEqual([])
    await user.click(within(kind).getByRole('radio', { name: 'Crédit' }))
    await user.click(within(line('Loyer ou crédit')).getByRole('button', { name: 'À moi' }))
    await within(card()).findByRole('button', { name: named('Crédit du logement 450 €, à toi, cochée') })
    expect(pills()[0]).toBe('Crédit du logement 450 €, à toi, cochée')
    expect(pills()).not.toContain('Loyer ou crédit')
    expect(charges(api).map(({ body }) => body)).toEqual([
      expect.objectContaining({ code: 'home_loan', label: 'Crédit du logement', theme: 1, scope: 'seat', owner_seat_id: SAM_SEAT, amount: euros(45_000) }),
    ])
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    expect(pills()[0]).toBe('Crédit du logement 450 €, à toi, déjà dite dans Logement')
    expect(dotted('Crédit du logement 450 €, à toi, déjà dite dans Logement')).toBe(true)
    expect(bubbleText()).toBe('Les crédits. Celui du logement, je l’ai déjà.')
    expect(plain(cardButton().textContent)).toBe('Rien d’autre')
  })

  it('le crédit du logement et la copro notés : Crédits s’ouvre sur ce qui est converti, son nom, puis ce qu’il a déjà', async () => {
    const { user } = await opens()
    await user.click(pill('Loyer ou crédit'))
    await user.click(within(line('Loyer ou crédit')).getByRole('radio', { name: 'Crédit' }))
    await user.type(amount('Loyer ou crédit'), '850')
    await user.click(within(line('Loyer ou crédit')).getByRole('button', { name: 'À deux' }))
    await user.click(pill('Copropriété'))
    await user.type(amount('Copropriété'), '240')
    await user.click(within(line('Copropriété')).getByRole('radio', { name: 'janv.' }))
    await user.click(within(line('Copropriété')).getByRole('button', { name: 'À deux' }))
    await within(card()).findByRole('button', { name: named('Copropriété 80 €, à deux, cochée') })
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    await waitFor(() => expect(bubbleText()).toBe('2 de notées. Copropriété : je compte 80 € par mois. Les crédits. Celui du logement, je l’ai déjà.'))
  })

  it('un loyer reste au logement : Crédits ne le montre pas', async () => {
    const { api, user } = await opens()
    await user.click(pill('Loyer ou crédit'))
    await user.click(within(line('Loyer ou crédit')).getByRole('radio', { name: 'Loyer' }))
    await user.type(amount('Loyer ou crédit'), '900')
    await user.click(within(line('Loyer ou crédit')).getByRole('button', { name: 'À deux' }))
    await within(card()).findByRole('button', { name: named('Loyer 900 €, à deux, cochée') })
    expect(charges(api).map(({ body }) => body)).toEqual([expect.objectContaining({ code: 'rent', label: 'Loyer', theme: 1, scope: 'shared' })])
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Crédits' })
    expect(pills()[0]).toBe('Crédit du logement')
    expect(bubbleText()).toBe('Les crédits.')
    expect(plain(cardButton().textContent)).toBe('Rien ici')
  })

  it('« Loyer » rouvert redemande « loyer, ou crédit ? » : passer au crédit pose le crédit du logement à la place du loyer', async () => {
    const rent = charge({ label: 'Loyer', code: 'rent', amount: euros(90_000) })
    const { api, user } = await opens(chargesDraft({ charges: [rent] }))
    await user.click(pill('Loyer 900 €, à deux, cochée'))
    const kind = within(line('Loyer')).getByRole('group', { name: 'Loyer, ou crédit\u202f?' })
    expect(within(kind).getAllByRole('radio').map((radio) => [radio.getAttribute('value'), (radio as HTMLInputElement).checked])).toEqual([
      ['rent', true],
      ['credit', false],
    ])
    await user.click(within(kind).getByRole('radio', { name: 'Crédit' }))
    await user.type(amount('Loyer'), '{Enter}')
    await within(card()).findByRole('button', { name: named('Crédit du logement 900 €, à deux, cochée') })
    expect(charges(api).map(({ method, path, body }) => [method, path, body])).toEqual([
      ['POST', `/budget/charges/${rent.id}/moves`, expect.objectContaining({ code: 'home_loan', label: 'Crédit du logement', theme: 1, scope: 'shared', amount: euros(90_000) })],
    ])
  })

  it('un crédit du logement dit dans Crédits revient dans Logement, à la place de « Loyer ou crédit »', async () => {
    const { user } = await opens(chargesDraft({ theme: 2, charges: [charge({ id: CAR_LOAN, label: 'Crédit du logement', code: 'home_loan', theme: 2, amount: euros(45_000) })] }))
    await user.click(screen.getByRole('button', { name: 'Logement, fait' }))
    await screen.findByRole('heading', { level: 2, name: 'Logement' })
    expect(pills()[0]).toBe('Crédit du logement 450 €, à deux, déjà dite dans Crédits')
    expect(pills()).not.toContain('Loyer ou crédit')
    expect(bubbleText()).toBe('Le logement. Le crédit du logement, je l’ai déjà.')
    // Dit dans Crédits, c'est un crédit : rouvert ici, il ne redemande pas « loyer, ou crédit ? ».
    await user.click(pill('Crédit du logement 450 €, à deux, déjà dite dans Crédits'))
    expect(within(line('Crédit du logement')).queryByRole('group', { name: 'Loyer, ou crédit\u202f?' })).toBeNull()
  })
})

// Le brouillon est celui du foyer, côté API (§ 5.1) : on le quitte et on le reprend où il en est, ici ou sur un autre appareil.
describe('« Poser le budget » : la reprise du brouillon', () => {
  it('quitter et revenir, ici ou ailleurs : l’écran reprend au thème et à l’étape enregistrés', async () => {
    const draft = chargesDraft({ theme: 4, charges: [charge()] })
    const { unmount } = await opens(draft)
    expect(screen.getByRole('heading', { level: 2, name: 'Manger' })).toBeTruthy()
    expect(rail().slice(0, 5)).toEqual(['Logement, fait', 'Crédits, fait', 'Voiture et transports, fait', 'Manger, en cours', 'Abonnements'])
    expect(bubbleText()).toBe('Manger. Courses, restos, à emporter…')
    unmount()
    // Un autre appareil : un autre client, rien de l'écran d'avant.
    await opens(draft)
    expect(screen.getByRole('heading', { level: 2, name: 'Manger' })).toBeTruthy()
    expect(totals()).toBe('À deux, par mois 60 € À toi, par mois 0 €')
  })

  it('Léa a avancé le brouillon pendant qu’on passait le thème : l’écran recharge au thème de Léa et Popote le dit', async () => {
    const { api, user } = await opens()
    api.draft = { ...api.draft, plan_version: 8, theme: 3 }
    await user.click(cardButton())
    await screen.findByRole('heading', { level: 2, name: 'Voiture et transports' })
    await waitFor(() => expect(bubbleText()).toBe('Léa vient de changer le budget. Je te montre.'))
    expect(rail()[2]).toBe('Voiture et transports, en cours')
    expect(api.sent.map(({ method, path, ifMatch }) => [method, path, ifMatch])).toEqual([['PATCH', '/budget/plan', '"v5"']])
  })
})
