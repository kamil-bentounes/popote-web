import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, Page } from '@playwright/test'
import { capture, expect, test } from './garde.ts'
import { CONTROLES } from './banc.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const ID = '00000000-0000-4000-8000-000000000001'
const INVENTEE = '00000000-0000-4000-8000-000000000002'

const valeur = (value: number, low = value, high = value) => ({ value, low, high })
const ligne = (rank: number, text: string, quantity: number | null, unit: string | null, food: string | null, state = 'recognized') => ({
  rank,
  text,
  quantity,
  unit,
  state,
  food: food === null ? null : { id: `a${rank}`, name: food },
})
const etape = (rank: number, text: string, nature: string, minutes: number, extra: object = {}) => ({
  rank,
  text,
  nature,
  minutes,
  time_origin: 'written',
  appliance_type: null,
  temperature_c: null,
  needs_check: false,
  ...extra,
})

const BASQUAISE = {
  id: ID,
  title: 'Cuisses de poulet à la basquaise',
  image_id: '00000000-0000-4000-8000-00000001aaaa',
  provenance: 'added',
  version: 3,
  servings: 4,
  recipe_servings: 4,
  servings_origin: 'written',
  freezable: true,
  preference: { kind: null, version: 0 },
  times: { for_you: 15, in_all: 70 },
  ingredients: [
    ligne(1, '800 g de cuisses de poulet', 800, 'g', 'poulet, cuisse, crue'),
    ligne(2, '3 poivrons rouges', 3, null, 'poivron rouge, cru'),
    ligne(3, '2 oignons', 2, null, 'oignon, cru'),
    ligne(4, '400 g de tomates concassées', 400, 'g', 'tomate, concassée, en conserve'),
    ligne(5, '2 gousses d’ail', 2, null, 'ail, cru'),
    ligne(6, '1 pincée de piment d’Espelette', null, null, null, 'seasoning'),
    ligne(7, 'un trait d’huile d’olive', null, null, 'huile d’olive', 'no_quantity'),
  ],
  steps: [
    etape(1, 'Coupe les poivrons en lanières et émince les oignons.', 'hands', 10),
    etape(2, 'Fais dorer les cuisses de poulet sur toutes les faces dans une cocotte.', 'watch', 5, { appliance_type: 'plaques' }),
    etape(3, 'Ajoute les légumes, les tomates et l’ail ; mélange.', 'hands', 5, { appliance_type: 'plaques' }),
    etape(4, 'Enfourne à couvert et laisse mijoter.', 'alone', 45, {
      appliance_type: 'four',
      temperature_c: 180,
      time_origin: 'estimated',
    }),
    etape(5, 'Saupoudre de piment et sers bien chaud.', 'hands', 5, { needs_check: true }),
  ],
  values: {
    kcal: valeur(500, 480, 540),
    protein_g: valeur(36),
    fiber_g: valeur(4.5),
    carb_g: valeur(52),
    fat_g: valeur(18),
    salt_g: valeur(1.2),
    grams: valeur(350),
  },
  values_unknown: null,
}

const INVENTEE_SANS_PHOTO = {
  ...BASQUAISE,
  id: INVENTEE,
  title: 'Galettes de pois chiches, sauce yaourt aux herbes',
  image_id: null,
  provenance: 'invented',
  servings: null,
  recipe_servings: null,
  servings_origin: null,
  values: null,
  values_unknown: { reason: 'no_servings', count: 0 },
}

const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><defs><linearGradient id="g" x2="1" y2="1">
<stop offset="0" stop-color="#e9a23b"/><stop offset="1" stop-color="#b5452a"/></linearGradient></defs><rect width="4" height="3" fill="url(#g)"/></svg>`

/** L'API simulée : la fiche à l'échelle des parts demandées, le goût qui avance sa version. */
async function simuleLApi(context: BrowserContext) {
  const lectures: string[] = []
  let preference: { kind: string | null; version: number } = BASQUAISE.preference
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname === '/api/v1/me') return route.fulfill({ json: MOI })
    if (url.pathname.startsWith('/api/v1/images/')) return route.fulfill({ contentType: 'image/svg+xml', body: PHOTO })
    if (url.pathname === `/api/v1/recipes/${ID}/preference` && request.method() === 'PUT') {
      const { kind } = request.postDataJSON() as { kind: string | null }
      if (kind !== preference.kind) preference = { kind, version: preference.version + 1 }
      return route.fulfill({ json: preference })
    }
    if (url.pathname === `/api/v1/recipes/${ID}`) {
      lectures.push(url.search)
      const parts = Number(url.searchParams.get('servings') ?? BASQUAISE.recipe_servings)
      const facteur = parts / BASQUAISE.recipe_servings
      return route.fulfill({
        json: {
          ...BASQUAISE,
          servings: parts,
          preference,
          ingredients: BASQUAISE.ingredients.map((l) => ({ ...l, quantity: l.quantity === null ? null : l.quantity * facteur })),
        },
      })
    }
    if (url.pathname === `/api/v1/recipes/${INVENTEE}`) return route.fulfill({ json: INVENTEE_SANS_PHOTO })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
  return lectures
}

async function pose(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => [...document.images].every((image) => image.complete))
}

async function tropPetits(page: Page) {
  return page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({
        nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName,
        boite: element.getBoundingClientRect(),
      }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}

/** Rien ne doit rester caché sous la barre des parts : défilée jusqu'en bas, la dernière section de la fiche passe au-dessus. */
async function auDessusDeLaBarre(page: Page) {
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const bas = await page
    .getByRole('button', { name: 'On aime' })
    .evaluate((bouton) => bouton.closest('section')!.getBoundingClientRect().bottom)
  const barre = await page.getByRole('group', { name: 'Parts' }).evaluate((parts) => parts.closest('.fixed')!.getBoundingClientRect().top)
  return bas <= barre
}

/** La barre des parts se pose au-dessus de « Parle-moi », présente sur chaque écran, sans la couvrir. */
async function auDessusDeParleMoi(page: Page) {
  const parts = await page
    .getByRole('group', { name: 'Parts' })
    .evaluate((parts) => parts.closest('.fixed')!.getBoundingClientRect().bottom)
  const parleMoi = await page
    .getByRole('button', { name: 'Parle-moi, ou écris' })
    .evaluate((barre) => barre.parentElement!.getBoundingClientRect().top)
  return parts <= parleMoi
}

test.use({ serviceWorkers: 'block' })

test('la fiche : photo, temps, valeurs, ingrédients et étapes ; les parts, le goût et la suppression ; 44 px, axe', async ({
  page,
  context,
}, info) => {
  const lectures = await simuleLApi(context)
  await page.goto(`/recettes/${ID}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Cuisses de poulet à la basquaise' })).toBeVisible()
  await pose(page)
  await expect(page.getByRole('list', { name: 'Ingrédients' }).getByRole('listitem')).toHaveCount(7)
  expect(await auDessusDeParleMoi(page), 'la barre des parts ne couvre pas « Parle-moi »').toBe(true)
  expect(await tropPetits(page)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'fiche.png')
  expect(await auDessusDeLaBarre(page), 'le bas de la fiche passe au-dessus de la barre des parts').toBe(true)
  await capture(page, info, 'fiche-bas.png', { fullPage: false })

  await page.getByRole('button', { name: 'Le détail des valeurs' }).click()
  await expect(page.getByRole('list', { name: 'Le détail des valeurs' })).toBeVisible()

  for (let fois = 0; fois < 9; fois += 1) await page.getByRole('button', { name: 'Une part de plus' }).click()
  await expect(page).toHaveURL(/servings=13/)
  await expect(page.getByText('C’est plus de 3 fois la recette.')).toBeVisible()
  expect(await auDessusDeLaBarre(page), 'la barre, plus haute avec son avertissement, ne couvre toujours rien').toBe(true)
  await expect(page.getByRole('list', { name: 'Ingrédients' }).getByText('2 600 g')).toBeVisible()
  expect(lectures[0]).toBe('')
  expect(lectures.at(-1)).toBe('?servings=13')

  await page.getByRole('button', { name: 'On aime' }).click()
  await expect(page.getByRole('button', { name: 'On aime' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Popote la reproposera.')).toBeVisible()
  await page.evaluate(() => scrollTo(0, 0))
  await pose(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'fiche-13-parts.png')

  await page.getByRole('button', { name: 'Supprimer' }).click()
  const feuille = page.getByRole('dialog', { name: 'Supprimer cette recette ?' })
  await expect(feuille).toBeVisible()
  await page.waitForTimeout(400)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'suppression.png', { fullPage: false })
  await feuille.getByRole('button', { name: 'Garder' }).click()
  await expect(feuille).toHaveCount(0)
})

test('une recette inventée, sans photo ni parts : le bandeau, le carré, la raison des valeurs, pas de barre des parts', async ({
  page,
  context,
}, info) => {
  await simuleLApi(context)
  await page.goto(`/recettes/${INVENTEE}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await pose(page)
  await expect(page.getByText('Inventée par Popote')).toBeVisible()
  await expect(page.getByText('Valeurs inconnues :')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Une part de plus' })).toHaveCount(0)
  expect(await tropPetits(page)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'aucun défilement horizontal').toBe(true)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'inventee.png')
})
