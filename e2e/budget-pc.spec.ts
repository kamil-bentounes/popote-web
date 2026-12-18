import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, Locator, Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { popoteColumn, QUIET_POPOTE } from './aides/popote.ts'

// Sur PC (spec du monde Budget, § 14) : l'écran Budget en deux colonnes à partir de 900 px, les blocs puis les dernières opérations
// en tableau ; la mise en place, la banque et les réglages gardent leur colonne unique, centrée.

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const SAM = '00000000-0000-4000-8000-0000000000b1'
const LEA = '00000000-0000-4000-8000-0000000000b2'
const euros = (cents: number) => ({ amount_cents: cents, currency: 'EUR' })
const place = (id: string, slot: number, display_name: string, is_me: boolean) => ({
  id,
  slot,
  display_name,
  is_me,
  color_slot: slot,
  linked: true,
  income: euros(is_me ? 260_000 : 140_000),
  income_confirmed: true,
  share_accepted: true,
})
const mise = (state: 'drafting' | 'posed') => ({
  state,
  plan_version: 3,
  step: state === 'drafting' ? 'incomes' : null,
  theme: null,
  share_rule: state === 'drafting' ? null : 'income',
  month: '2026-11',
  places: [place(SAM, 1, 'Sam', true), place(LEA, 2, 'Léa', false)],
  charges: [],
  forgotten: [],
  totals: { shared: euros(0), seats: [] },
})
const virement = (id: string, first_name: string, is_me: boolean, color_slot: number, cents: number) => ({
  id,
  version: 1,
  forecast: false,
  calendar: 'open',
  month: '2026-11',
  person: { first_name, is_me, color_slot },
  amount: euros(cents),
  state: 'received',
  announced_at: null,
  announced_source: null,
  received: euros(cents),
  received_on: '2026-11-02',
  shortfalls: [],
})
const poste = (id: string, label: string, spent: number, planned: number) => ({ charge_id: id, label, spent: euros(spent), planned: euros(planned), over_by: null })

// L'état de la capture 50 : vendredi 13 novembre, tout est rangé, 299 € pour finir le mois.
const ETAT = {
  today: '2026-11-13',
  month: '2026-11',
  days_left: 18,
  currency: 'EUR',
  setup: { state: 'posed', started: true, step: null, theme: null, tracking_from: '2026-10-01', transfers_from: '2026-11-01' },
  partner: { joined: true, first_name: 'Léa' },
  my_share: { state: 'accepted', amount: euros(69_100) },
  pending_for_me: { proposal: null, advances_to_confirm: [] },
  bubble: { situation: 'all_sorted', amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null },
  to_finish: {
    mode: 'finish',
    state: 'ok',
    note: null,
    starts_on: null,
    amount: euros(29_900),
    per_day: euros(1_600),
    balance: euros(37_930),
    balance_kind: 'closingBooked',
    pending_debit: euros(0),
    reserved: { total: euros(8_000), items: [{ charge_id: '00000000-0000-4000-8000-0000000000f4', label: 'Copropriété', due_month: '2027-01', amount: euros(8_000) }] },
    cushion: euros(0),
    shortfalls: [],
    partial: false,
    read_at: '2026-11-13T20:00:00Z',
    read_state: 'fresh',
  },
  transfers: [virement('00000000-0000-4000-8000-0000000000a1', 'Sam', true, 1, 69_100), virement('00000000-0000-4000-8000-0000000000a2', 'Léa', false, 2, 37_200)],
  late_transfers: [],
  next_transfers: [],
  transfers_focus: 'current',
  calendar: { state: 'open', prepared_on: '2026-10-29', next_prepare_on: '2026-11-29' },
  month_paid: true,
  advances: [],
  double_payments: [],
  posts: [
    poste('00000000-0000-4000-8000-0000000000c1', 'Courses', 32_500, 50_000),
    poste('00000000-0000-4000-8000-0000000000c2', 'Restaurants', 11_800, 20_000),
    poste('00000000-0000-4000-8000-0000000000c3', 'Sorties et culture', 8_500, 10_000),
    poste('00000000-0000-4000-8000-0000000000c4', 'Fast-food à emporter', 5_300, 8_000),
  ],
  fixed: { passed: 3, total: 3, items: [] },
  to_sort: { count: 0, pending_at_bank: 0, household: 0, personal_mine: 0 },
  set_aside: { total: euros(0), leftover_to_decide: euros(0), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
  leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposed_choice: null, proposed_always: null, proposer: null, effective_month: null, rule: 'ask' },
  personal: { any_connected: false, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: false } },
  review: { month: '2026-10', state: 'done', defaulted: false, reason: 'review', figures_read_at: null },
  bank: {
    state: 'connected',
    bank_name: 'Banque d’essai',
    granted_by: { first_name: 'Sam', is_me: true },
    valid_until: '2027-05-01T00:00:00Z',
    access_days_left: 169,
    can_take_over: false,
    unreachable_since: null,
    consents: [],
  },
  tile: { state: 'remaining', remaining_cents: 29_900, month: '2026-11' },
}

// Les charges à deux sont vides : chaque règle de partage rend deux parts nulles.
const partage = (rule: 'income' | 'half') => ({
  rule,
  available: true,
  sum: euros(0),
  parts: [
    { seat_id: SAM, slot: 1, share: euros(0), effort_percent: 0 },
    { seat_id: LEA, slot: 2, share: euros(0), effort_percent: 0 },
  ],
})
const PARTAGES = { total: euros(0), custom_bps: null, rules: [partage('income'), partage('half')] }

const operation = (id: string, date: string, bank_label: string, cents: number, status: 'to_sort' | 'validated') => ({
  id,
  version: 1,
  date,
  counted_month: '2026-11',
  direction: 'debit',
  amount: euros(cents),
  bank_label,
  label: { kind: 'post', charge_id: '00000000-0000-4000-8000-0000000000c1', charge_label: 'Courses', seat_id: null, seat_name: null },
  status,
  estimated: status === 'to_sort',
  chosen: false,
  question: null,
  validated_at: status === 'validated' ? '2026-11-12T20:00:00Z' : null,
  validated_by: status === 'validated' ? { first_name: 'Sam', is_me: true } : null,
  scope: 'household',
  owner: null,
  transfer_answers: [],
})
const OPERATIONS = {
  to_sort: { items: [operation('00000000-0000-4000-8000-000000000b01', '2026-11-13', 'CB SUPERMARCHE DU PORT', -6_340, 'to_sort')], next_cursor: null },
  validated: { items: [operation('00000000-0000-4000-8000-000000000b02', '2026-11-12', 'CB MARCHE DES HALLES', -2_150, 'validated')], next_cursor: null },
}

// Les réglages d'un foyer posé sans charge ni banque : les deux places, rien de retenu.
const reglage = (seat_id: string, slot: number, first_name: string, is_me: boolean) => ({
  seat_id,
  slot,
  person: { first_name, is_me },
  income: euros(is_me ? 260_000 : 140_000),
  income_editable: is_me,
  personal_charges: { count: 0, monthly: euros(0) },
  recurring_advance_charges: 0,
  share_bps: null,
})
const REGLAGES = {
  bank: null,
  changes_from: '2026-12-01',
  leftover_rule: 'ask',
  memory: 'one_year',
  personal_accounts: [],
  plan: { state: 'posed', version: 3 },
  remembered_rules: 0,
  seats: [reglage(SAM, 1, 'Sam', true), reglage(LEA, 2, 'Léa', false)],
  share_rule: 'income',
  shared_charges: { count: 0, monthly: euros(0) },
}

const FOYER = {
  id: 'f1',
  name: 'Foyer de Sam et Léa',
  custom_name: null,
  name_version: 1,
  seats: 2,
  members: [
    { id: 'p1', first_name: 'Sam', role: 'owner', is_me: true, color_slot: 1 },
    { id: 'p2', first_name: 'Léa', role: 'member', is_me: false, color_slot: 2 },
  ],
}

const BANQUES = { items: [{ name: 'La Banque Postale', country: 'FR', group: null, entities_count: 1 }], next: null }

async function simuleLApi(context: BrowserContext, setup: 'drafting' | 'posed', operations: typeof OPERATIONS = OPERATIONS, etat: typeof ETAT = ETAT) {
  await context.route('**/api/**', async (route) => {
    const reponses: Record<string, unknown> = {
      ...QUIET_POPOTE,
      '/api/v1/me': MOI,
      '/api/v1/household': FOYER,
      '/api/v1/me/budget': etat,
      '/api/v1/budget/setup': mise(setup),
      '/api/v1/budget/catalog': { themes: [] },
      '/api/v1/budget/proposals/current': { proposal: null, last_answered: null },
      '/api/v1/budget/bank-connections': { items: [] },
      '/api/v1/budget/label-rules': { items: [] },
      '/api/v1/budget/banks': BANQUES,
      '/api/v1/budget/share-options': PARTAGES,
      '/api/v1/budget/settings': REGLAGES,
      '/api/v1/budget/leftovers/current': { leftover: null, rule: 'ask', rule_proposal: null, untaken_to_cushion: null },
      '/api/v1/budget/advances': { advances: [] },
    }
    const url = new URL(route.request().url())
    const reponse = url.pathname === '/api/v1/budget/operations' ? operations[url.searchParams.get('status') as keyof typeof OPERATIONS] : reponses[url.pathname]
    // Toute autre adresse est une lecture que ce test ne prévoit pas : la garde relèvera l'erreur de console.
    return reponse === undefined ? route.abort() : route.fulfill({ json: reponse })
  })
}

const boite = async (locator: Locator) => {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('élément invisible')
  return box
}
const bloc = (page: Page, texte: string) => page.locator('.bloc', { hasText: texte }).first()

/** La colonne est centrée à gauche de celle de Popote (spec § 9) : autant de marge à gauche qu'à droite, au pixel près. */
async function centree(page: Page, locator: Locator) {
  const { x, width } = await boite(locator)
  const largeur = (await boite(popoteColumn(page))).x
  expect(Math.abs(x - (largeur - x - width)), 'marges gauche et droite').toBeLessThanOrEqual(1)
  return width
}

test.use({ serviceWorkers: 'block' })

const HORS_PC = 'la mise en page du PC se mesure au projet pc ; le téléphone garde sa colonne'

test('l’écran Budget : à gauche le bloc du haut, les virements et les postes, à côté les dernières opérations ; aucune violation axe', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(context, 'posed')
  await page.goto('/budget')
  const haut = bloc(page, 'Pour finir novembre')
  const virements = bloc(page, 'Ton virement')
  const postes = bloc(page, 'Restaurants')
  const tableau = page.getByRole('table', { name: 'Les dernières opérations' })
  await expect(tableau.getByRole('row')).toHaveCount(3)
  await expect(page.locator('[data-entree="en-cours"]')).toHaveCount(0)

  const [h, v, p, t] = [await boite(haut), await boite(virements), await boite(postes), await boite(page.locator('.bloc', { has: tableau }))]
  expect(v.x, 'les virements sous le bloc du haut').toBe(h.x)
  expect(v.y).toBeGreaterThan(h.y + h.height)
  expect(p.x, 'les postes sous les virements').toBe(h.x)
  expect(p.y).toBeGreaterThan(v.y + v.height)
  expect(t.x, 'le tableau à droite des blocs').toBeGreaterThan(h.x + h.width)
  expect(Math.abs(t.y - h.y), 'les deux colonnes commencent à la même hauteur').toBeLessThanOrEqual(1)
  expect(t.width, 'le tableau, la plus large').toBeGreaterThan(h.width)
  await expect(tableau.getByRole('row').nth(1)).toContainText('CB SUPERMARCHE DU PORT')
  const colonnes = page.locator('.bloc').first().locator('xpath=ancestor::div[contains(@class, "grid")][1]')
  await centree(page, colonnes)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})

test('le libellé de la banque passe à la ligne entre deux mots, jamais au milieu d’un mot ni d’un nombre', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  const libelles = ['PRLV SEPA EDF CLIENTS PARTICULIERS', 'PRLV SEPA CAF 0123456789 ALLOCATIONS FAMILIALES']
  await simuleLApi(context, 'posed', {
    ...OPERATIONS,
    validated: {
      items: libelles.map((libelle, rang) => operation(`00000000-0000-4000-8000-000000000b1${rang}`, '2026-11-12', libelle, -2_150, 'validated')),
      next_cursor: null,
    },
  })
  await page.goto('/budget')
  const tableau = page.getByRole('table', { name: 'Les dernières opérations' })
  for (const libelle of libelles) {
    const lignes = await tableau.getByText(libelle, { exact: true }).evaluate((cellule) => {
      const texte = cellule.firstChild as Text
      const lignesDe = (debut: number, fin: number) => {
        const range = document.createRange()
        range.setStart(texte, debut)
        range.setEnd(texte, fin)
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
      }
      let debut = 0
      const mots = texte.data.split(' ').map((mot) => {
        const lignes = lignesDe(debut, debut + mot.length)
        debut += mot.length + 1
        return [mot, lignes] as const
      })
      return { libelle: lignesDe(0, texte.data.length), mots: mots.filter(([, nombre]) => nombre > 1).map(([mot]) => mot) }
    })
    expect(lignes.libelle, `« ${libelle} » tient sur plusieurs lignes : la mesure a un sens`).toBeGreaterThan(1)
    expect(lignes.mots, `les mots coupés de « ${libelle} »`).toEqual([])
  }
})

test('une opération validée : la coche suit son étiquette sur la même ligne', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', 'le tableau est celui du PC ; au téléphone, « Mon compte » montre la même étiquette')
  await simuleLApi(context, 'posed')
  await page.goto('/budget')
  const etiquette = page.getByRole('table', { name: 'Les dernières opérations' }).getByRole('link', { name: 'Courses validée' })
  const { texte, coche } = await etiquette.evaluate((lien) => {
    const range = document.createRange()
    range.selectNodeContents(lien.firstChild!)
    return { texte: range.getBoundingClientRect().toJSON() as DOMRect, coche: lien.querySelector('svg')!.getBoundingClientRect().toJSON() as DOMRect }
  })
  expect(coche.left, 'la coche à droite du mot').toBeGreaterThanOrEqual(texte.right)
  expect(coche.top, 'la coche sur la ligne du mot').toBeLessThan(texte.bottom)
})

test('« À ranger », tout rangé, une opération en attente chez la banque : la note se lit hors de l’arc du sol', async ({ page, context }) => {
  await simuleLApi(context, 'posed', { ...OPERATIONS, to_sort: { items: [], next_cursor: null } }, { ...ETAT, to_sort: { ...ETAT.to_sort, pending_at_bank: 1 } })
  await page.goto('/budget/operations')
  const note = page.getByText('Une autre opération est en attente chez ta banque', { exact: false })
  await expect(note).toBeVisible()
  const [n, sol] = [await boite(note), await boite(page.locator('.sol'))]
  // Le filet du sol est un arc de 38 px de haut : la note est au-dessus, ou tout entière dessous.
  expect(n.y + n.height <= sol.y || n.y >= sol.y + 38, `la note (${Math.round(n.y)} à ${Math.round(n.y + n.height)} px) et l’arc (${Math.round(sol.y)} à ${Math.round(sol.y + 38)} px)`).toBe(true)
})

test('à 899 px, l’écran Budget garde sa colonne de téléphone', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'pc', HORS_PC)
  await simuleLApi(context, 'posed')
  await page.setViewportSize({ width: 899, height: 900 })
  await page.goto('/budget')
  const postes = bloc(page, 'Restaurants')
  await expect(postes).toBeVisible()
  await expect(page.locator('[data-entree="en-cours"]')).toHaveCount(0)
  const [h, v, p] = [await boite(bloc(page, 'Pour finir novembre')), await boite(bloc(page, 'Ton virement')), await boite(postes)]
  expect(p.x).toBe(h.x)
  expect(p.y, 'les postes sous les virements').toBeGreaterThan(v.y + v.height)
  await expect(page.getByRole('table')).toHaveCount(0)
})

for (const [ecran, adresse, setup, texte] of [
  ['la mise en place', '/budget/poser', 'drafting', 'Sam gagne'],
  ['la banque', '/budget/banque', 'posed', 'La Banque Postale'],
  ['les réglages', '/budget/reglages', 'posed', 'Ce que j’ai retenu'],
] as const) {
  test(`${ecran} garde sa colonne unique, centrée ; aucune violation axe`, async ({ page, context }, info) => {
    test.skip(info.project.name !== 'pc', HORS_PC)
    await simuleLApi(context, setup)
    await page.goto(adresse)
    const contenu = bloc(page, texte)
    await expect(contenu).toBeVisible()
    expect(await centree(page, contenu)).toBeLessThanOrEqual(480)
    expect(await centree(page, page.locator('header'))).toBeLessThanOrEqual(480)
    expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  })
}
