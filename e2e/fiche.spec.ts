import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, Page } from '@playwright/test'
import { capture, expect, expectNoHorizontalScroll, test } from './garde.ts'
import { CONTROLES } from './banc.ts'
import { isClearOfPopote, QUIET_POPOTE } from './aides/popote.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }
const ID = '00000000-0000-4000-8000-000000000001'
const INVENTEE = '00000000-0000-4000-8000-000000000002'
const BROUILLON_ID = '00000000-0000-4000-8000-0000000000d1'

const valeur = (value: number, low = value, high = value) => ({ value, low, high })
const ligne = (rank: number, text: string, name: string, quantity: number | null, unit: string | null, food: string | null, state = 'recognized') => ({
  rank,
  text,
  name,
  quantity,
  unit,
  state,
  food: food === null ? null : { id: `a${rank}`, name: food, everyday_name: food.split(',')[0] },
})
const etape = (rank: number, text: string, nature: string, minutes: number, extra: object = {}) => ({
  rank,
  text,
  nature,
  minutes,
  hands_minutes: null,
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
    ligne(1, '800 g de cuisses de poulet', 'cuisses de poulet', 800, 'g', 'poulet, cuisse, crue'),
    ligne(2, '3 poivrons rouges', 'poivrons rouges', 3, null, 'poivron rouge, cru'),
    ligne(3, '2 oignons', 'oignons', 2, null, 'oignon, cru'),
    ligne(4, '400 g de tomates concassées', 'tomates concassées', 400, 'g', 'tomate, concassée, en conserve'),
    ligne(5, '2 gousses d’ail', 'ail', 2, null, 'ail, cru'),
    ligne(6, '1 pincée de piment d’Espelette', 'piment d’Espelette', null, null, null, 'seasoning'),
    ligne(7, 'un trait d’huile d’olive', 'huile d’olive', null, null, 'huile d’olive', 'no_quantity'),
  ],
  steps: [
    etape(1, 'Coupe les poivrons en lanières et émince les oignons.', 'hands', 10),
    etape(
      2,
      'Dans une cocotte sur feu moyen, fais chauffer l’huile, puis fais dorer les cuisses de poulet sur toutes les faces. Retire-les et ' +
        'réserve-les au chaud, puis fais suer les oignons quelques minutes avant de remettre le poulet.',
      'watch',
      5,
      { appliance_type: 'plaques' },
    ),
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

/** Le brouillon de la même recette, prêt à garder : ses étapes, longues comme celles des recettes reprises. */
const BROUILLON = {
  id: BROUILLON_ID,
  version: 2,
  source: 'text',
  state: 'ready',
  title: BASQUAISE.title,
  servings: 4,
  servings_origin: 'written',
  ingredients: [],
  steps: BASQUAISE.steps.map(({ rank, needs_check, ...step }) => ({ ...step, id: `s${rank}`, checks: needs_check ? ['oven_temperature'] : [] })),
  values: null,
  values_unknown: { reason: 'no_servings', count: 0 },
  questions: [],
  missing: [],
  parts: [],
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
    if (url.pathname === `/api/v1/recipe-drafts/${BROUILLON_ID}`) return route.fulfill({ json: BROUILLON })
    if (url.pathname in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[url.pathname] })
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
  const barre = await page.getByRole('group', { name: 'Parts' }).evaluate((parts) => parts.closest('.sticky')!.getBoundingClientRect().top)
  return bas <= barre
}

/**
 * Rien de la fiche ne se voit sous la barre des parts collée en bas : ni entre elle et la barre de Popote sur un téléphone, ni entre elle
 * et le bas de l'écran sur PC. En haut de la fiche, les ingrédients passent sous ce bas.
 */
async function rienSousLaBarre(page: Page) {
  await page.evaluate(() => scrollTo(0, 0))
  return page.getByRole('group', { name: 'Parts' }).evaluate((parts) => {
    const barre = parts.closest('.sticky')!
    const boite = barre.getBoundingClientRect()
    const popote = document.querySelector('.barre-popote')
    const bas = popote !== null && popote.getBoundingClientRect().width > 0 ? popote.getBoundingClientRect().top : innerHeight
    const x = boite.left + boite.width / 2
    return [boite.bottom + 1, (boite.bottom + bas) / 2, bas - 1].every((y) => barre.contains(document.elementFromPoint(x, y)))
  })
}

/**
 * Le texte d'une étape garde la largeur de sa ligne : au moins 16 rem, ou tout ce qui reste après son numéro (et la poignée du
 * brouillon) ; la pastille et la durée passent dessous plutôt que de l'écraser. Les étapes reprises font souvent cinq phrases.
 */
async function etapesLisibles(page: Page) {
  const etroites = await page
    .getByRole('heading', { level: 2, name: 'Étapes' })
    .locator('xpath=following-sibling::ol[1]/li')
    .evaluateAll((lignes) =>
      lignes.flatMap((ligne) => {
        const texte = [...ligne.querySelectorAll('span')].find((span) => span.textContent!.length > 20 && span.children.length === 0)!
        const boite = texte.getBoundingClientRect()
        const parent = texte.parentElement!
        const place = parent.getBoundingClientRect().right - parseFloat(getComputedStyle(parent).paddingRight) - boite.left
        const voulu = Math.min(16 * parseFloat(getComputedStyle(document.documentElement).fontSize), place)
        return boite.width < voulu - 1 ? [`« ${texte.textContent!.slice(0, 30)}… » : ${Math.round(boite.width)} px sur ${Math.round(place)}`] : []
      }),
    )
  expect(etroites).toEqual([])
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
  await etapesLisibles(page)
  const parts = await page.getByRole('group', { name: 'Parts' }).evaluate((group) => group.closest('.sticky')!.getBoundingClientRect().toJSON() as DOMRect)
  expect(await isClearOfPopote(page, parts), 'la barre des parts ne couvre pas Popote').toBe(true)
  expect(await rienSousLaBarre(page), 'la fiche ne se voit pas sous la barre des parts').toBe(true)
  expect(await tropPetits(page)).toEqual([])
  await expectNoHorizontalScroll(page)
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

test('au clavier, ce que la fiche dit sous « Plus jamais » ne reste pas sous la barre des parts, ni « C’est défait. » qui le défait', async ({
  page,
  context,
}) => {
  await simuleLApi(context)
  await page.goto(`/recettes/${ID}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Cuisses de poulet à la basquaise' })).toBeVisible()
  await pose(page)
  const plusJamais = page.getByRole('button', { name: 'Plus jamais' })
  const barre = page.getByRole('group', { name: 'Parts' }).locator('xpath=ancestor::div[contains(@class, "sticky")][1]')
  // Là où une tabulation laisse le bouton : juste au-dessus de la barre collée en bas, la phrase qu'il fait écrire tombe dessous.
  const auBordDeLaBarre = async () => {
    const haut = await barre.evaluate((element) => element.getBoundingClientRect().top)
    await plusJamais.evaluate((bouton, haut) => scrollBy(0, bouton.getBoundingClientRect().bottom - (haut - 4)), haut)
  }
  const visible = async (texte: string) => {
    const phrase = page.locator('output').filter({ hasText: texte })
    await expect(phrase).toBeVisible()
    const bas = await phrase.evaluate((element) => element.getBoundingClientRect().bottom)
    const haut = await barre.evaluate((element) => element.getBoundingClientRect().top)
    return bas <= haut
  }

  await auBordDeLaBarre()
  await plusJamais.focus()
  await page.keyboard.press('Enter')
  await expect(plusJamais).toHaveAttribute('aria-pressed', 'true')
  expect(await visible('Elle n’est plus proposée ni listée'), 'la phrase de « Plus jamais » passe au-dessus de la barre').toBe(true)

  await auBordDeLaBarre()
  await page.keyboard.press('Enter')
  await expect(plusJamais).toHaveAttribute('aria-pressed', 'false')
  expect(await visible('C’est défait.'), '« C’est défait. » passe au-dessus de la barre').toBe(true)
})

/** Les valeurs d'une part en fourchette, plus larges que les valeurs exactes : celles d'une recette où les œufs se comptent à la pièce. */
const EN_FOURCHETTE = { ...BASQUAISE.values, fiber_g: valeur(3.1, 2.8, 3.4), carb_g: valeur(71.8, 70.2, 73.6), fat_g: valeur(16.8, 16.4, 17.2) }

test('le brouillon d’un titre de 200 lettres sans espace : il se replie dans le récapitulatif, rien ne déborde', async ({ page, context }) => {
  await simuleLApi(context)
  const titre = 'Clafoutis'.repeat(22) + 'xx'
  await context.route(`**/api/v1/recipe-drafts/${BROUILLON_ID}`, (route) => route.fulfill({ json: { ...BROUILLON, title: titre } }))
  await page.goto(`/recettes/brouillon/${BROUILLON_ID}`)
  const recapitulatif = page.getByRole('article', { name: 'Le récapitulatif' })
  await expect(recapitulatif.getByRole('heading', { level: 1, name: titre })).toBeVisible()
  const deborde = await recapitulatif.evaluate((carte) => {
    const texte = document.createRange()
    texte.selectNodeContents(carte.querySelector('h1')!)
    return [...texte.getClientRects()].some((ligne) => ligne.right > carte.getBoundingClientRect().right + 0.5)
  })
  expect(deborde).toBe(false)
  await expectNoHorizontalScroll(page)
})

for (const [ecran, chemin, corps] of [
  ['la fiche', `/recettes/${ID}`, { ...BASQUAISE, values: EN_FOURCHETTE }],
  ['le brouillon', `/recettes/brouillon/${BROUILLON_ID}`, { ...BROUILLON, values: EN_FOURCHETTE, values_unknown: null }],
] as const) {
  test(`${ecran}, le détail des valeurs en fourchette : chaque valeur tient dans sa tuile`, async ({ page, context }, info) => {
    await simuleLApi(context)
    await context.route(`**/api/v1/${chemin.includes('brouillon') ? 'recipe-drafts' : 'recipes'}/*`, (route) => route.fulfill({ json: corps }))
    await page.goto(chemin)
    await page.getByRole('button', { name: 'Le détail des valeurs' }).click()
    const detail = page.getByRole('list', { name: 'Le détail des valeurs' })
    await expect(detail.getByText('16,4\u00a0à\u00a017,2\u00a0g')).toBeVisible()
    await pose(page)
    const debordent = await detail.getByRole('listitem').evaluateAll((tuiles) =>
      tuiles.flatMap((tuile) => {
        const bord = tuile.getBoundingClientRect()
        const liste = tuile.parentElement!.getBoundingClientRect()
        const texte = document.createRange()
        texte.selectNodeContents(tuile)
        const dehors = [...texte.getClientRects()].some((ligne) => ligne.right > bord.right + 0.5)
        return dehors || bord.right > liste.right + 0.5 ? [tuile.textContent!] : []
      }),
    )
    expect(debordent).toEqual([])
    await expectNoHorizontalScroll(page)
    await detail.scrollIntoViewIfNeeded()
    await capture(page, info, 'detail-des-valeurs.png', { fullPage: false })
  })
}

test('« Supprimer » une recette jamais cuisinée mais au menu : la feuille dit de la retirer du menu, ni « déjà cuisinée » ni « Plus jamais »', async ({
  page,
  context,
  problemes,
}) => {
  await simuleLApi(context)
  await context.route(`**/api/v1/recipes/${ID}`, (route) =>
    route.request().method() === 'DELETE'
      ? route.fulfill({ status: 409, contentType: PROBLEME, json: { title: 'Refus', status: 409, code: 'recette_au_menu' } })
      : route.fallback(),
  )
  await page.goto(`/recettes/${ID}`)
  await page.getByRole('button', { name: 'Supprimer' }).click()
  const feuille = page.getByRole('dialog', { name: 'Supprimer cette recette ?' })
  await feuille.getByRole('button', { name: 'Supprimer' }).click()
  await expect(feuille.getByText('Elle est au menu : retire-la du menu, puis supprime-la.')).toBeVisible()
  await expect(feuille.getByText(/déjà été cuisinée/)).toHaveCount(0)
  await expect(feuille.getByRole('button')).toHaveText(['Fermer'])
  expect(problemes.splice(0)).toEqual([expect.stringMatching(/status of 409/)])
  await feuille.getByRole('button', { name: 'Fermer' }).click()
  await expect(feuille).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/recettes/${ID}$`))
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
  await expectNoHorizontalScroll(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'inventee.png')
})

for (const ecran of ['téléphone', 'PC']) {
  test(`${ecran}, une étape écrite puis « Ajouter un ingrédient » : la question et ses deux boutons tiennent dans le cadre jaune`, async ({
    page,
    context,
  }, info) => {
    test.skip((ecran === 'PC') !== (info.project.name === 'pc'), `l’écran ${ecran} seulement`)
    await simuleLApi(context)
    await page.goto(`/recettes/brouillon/${BROUILLON_ID}`)
    const recapitulatif = page.getByRole('article', { name: 'Le récapitulatif' })
    await recapitulatif.getByRole('button', { name: 'Ajouter une étape' }).click()
    await recapitulatif.getByRole('form').getByLabel('L’étape').fill('Parsemer de persil.')
    await recapitulatif.getByRole('button', { name: 'Ajouter un ingrédient' }).click()
    const question = recapitulatif.getByRole('group', { name: 'Pas encore enregistré. Je jette ce que tu as écrit\u202f?' })
    await expect(question.getByRole('button', { name: 'Continuer d’écrire' })).toBeFocused()
    const dehors = await question.evaluate((cadre) => {
      const bord = cadre.getBoundingClientRect()
      const phrase = cadre.querySelector('legend')!.getBoundingClientRect()
      return [...cadre.querySelectorAll('button')].flatMap((bouton) => {
        const boite = bouton.getBoundingClientRect()
        const dedans = boite.left >= bord.left && boite.right <= bord.right && boite.top >= phrase.bottom && boite.bottom <= bord.bottom
        return dedans ? [] : [`${bouton.textContent} ${Math.round(boite.left)}-${Math.round(boite.right)} × ${Math.round(boite.top)}-${Math.round(boite.bottom)}`]
      })
    })
    expect(dehors, 'les boutons sous la phrase, dans le cadre').toEqual([])
    await expectNoHorizontalScroll(page)
  })
}

test('le brouillon d’une recette reprise : ses étapes longues se lisent sur toute leur ligne ; axe', async ({ page, context }, info) => {
  await simuleLApi(context)
  await page.goto(`/recettes/brouillon/${BROUILLON_ID}`)
  await expect(page.getByRole('heading', { level: 1, name: BASQUAISE.title })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Étapes' })).toBeVisible()
  await etapesLisibles(page)
  await expectNoHorizontalScroll(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'brouillon.png')
})
