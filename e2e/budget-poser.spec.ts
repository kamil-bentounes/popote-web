import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { CONTROLES } from './banc.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const SAM = '00000000-0000-4000-8000-0000000000b1'
const LEA = '00000000-0000-4000-8000-0000000000b2'
const euros = (cents: number) => ({ amount_cents: cents, currency: 'EUR' })
const place = (id: string, slot: number, display_name: string, is_me: boolean, cents: number) => ({
  id,
  slot,
  display_name,
  is_me,
  linked: is_me,
  income: euros(cents),
  income_confirmed: false,
  share_accepted: false,
})
const pastille = (code: string, label: string, period = 'month') => ({ code, label, period, nature: 'fixed', also_in: [], credit_code: null })

// Le catalogue tel que le rend l'API (les libellés de `catalogue.py`) ; le premier thème au complet, les autres pour la rangée.
const CATALOGUE = {
  themes: [
    {
      number: 1,
      label: 'Logement',
      pastilles: [
        pastille('rent', 'Loyer ou crédit'),
        pastille('electricity', 'Électricité'),
        pastille('gas', 'Gaz'),
        pastille('water', 'Eau', 'quarter'),
        pastille('internet', 'Internet'),
        pastille('home_insurance', 'Assurance habitation'),
        pastille('condo', 'Copropriété', 'quarter'),
        pastille('property_tax', 'Taxe foncière', 'year'),
      ],
    },
    { number: 2, label: 'Crédits', pastilles: [pastille('car_loan', 'Crédit auto')] },
    { number: 3, label: 'Voiture et transports', pastilles: [pastille('car_insurance', 'Assurance auto')] },
    { number: 4, label: 'Manger', pastilles: [pastille('groceries', 'Courses')] },
    { number: 5, label: 'Abonnements', pastilles: [pastille('mobile_plan', 'Forfait mobile')] },
    { number: 6, label: 'Santé et loisirs', pastilles: [pastille('health_insurance', 'Mutuelle')] },
    { number: 7, label: 'Enfants et animaux', pastilles: [pastille('pet_food', 'Croquettes')] },
  ],
}

const charge = (id: string, code: string, label: string, scope: 'shared' | 'seat', owner: string | null, cents: number) => ({
  id,
  scope,
  owner_seat_id: owner,
  label,
  code,
  theme: 1,
  amount: euros(cents),
  period: 'month',
  due_month: null,
  nature: 'fixed',
  version: 1,
})

// Le brouillon de la capture 04 : au logement, des charges déjà cochées, à deux et à chacun.
const BROUILLON = {
  state: 'drafting',
  plan_version: 5,
  step: 'charges',
  theme: 1,
  places: [place(SAM, 1, 'Sam', true, 260_000), place(LEA, 2, 'Léa', false, 140_000)],
  charges: [
    charge('00000000-0000-4000-8000-0000000000e1', 'electricity', 'Électricité', 'shared', null, 6_000),
    charge('00000000-0000-4000-8000-0000000000e2', 'internet', 'Internet', 'shared', null, 3_000),
    charge('00000000-0000-4000-8000-0000000000e3', 'home_insurance', 'Assurance habitation', 'seat', LEA, 1_240),
  ],
  totals: { shared: euros(9_000), seats: [{ seat_id: SAM, own: euros(0) }, { seat_id: LEA, own: euros(1_240) }] },
}

async function simuleLApi(context: BrowserContext) {
  await context.route('**/api/**', async (route) => {
    const chemin = new URL(route.request().url()).pathname
    if (chemin === '/api/v1/me') return route.fulfill({ json: MOI })
    if (chemin === '/api/v1/budget/setup') return route.fulfill({ json: BROUILLON })
    if (chemin === '/api/v1/budget/catalog') return route.fulfill({ json: CATALOGUE })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
}

async function pasDeDebordement(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
}

// Les boutons radio sont cachés sous leur étiquette, qui est la cible : c'est elle qu'on mesure.
async function tropPetits(page: Page) {
  return page.locator(`${CONTROLES}, label:has(> input[type=radio])`).evaluateAll((elements) =>
    elements
      .filter((element) => !(element instanceof HTMLInputElement && element.type === 'radio'))
      .map((element) => ({ nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName, boite: element.getBoundingClientRect() }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ context }) => {
  await simuleLApi(context)
})

test('les charges d’un thème : pastilles et ligne ouverte tiennent dans l’écran, chaque cible fait 44 px, aucune violation axe', async ({ page }) => {
  await page.goto('/budget/poser')
  const carte = page.getByRole('region', { name: 'Logement' })
  await expect(carte.getByRole('button', { name: /^Électricité 60\s€\s?, à deux, cochée$/ })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
  await pasDeDebordement(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])

  // La ligne la plus haute : par trimestre, avec ses douze mois.
  await carte.getByRole('button', { name: 'Copropriété' }).click()
  await expect(carte.getByRole('group', { name: 'Elle tombe quand, la prochaine fois ?' })).toBeVisible()
  await pasDeDebordement(page)
  expect(await tropPetits(page)).toEqual([])
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
})
