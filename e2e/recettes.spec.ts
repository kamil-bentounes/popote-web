import AxeBuilder from '@axe-core/playwright'
import type { BrowserContext, Page } from '@playwright/test'
import { capture, expect, expectNoHorizontalScroll, test } from './garde.ts'
import { CONTROLES } from './banc.ts'
import { QUIET_POPOTE } from './aides/popote.ts'

const BALISES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const PROBLEME = 'application/problem+json'
const MOI = { id: 'p1', email: 'sam@exemple.fr', display_name: 'Sam', household: { id: 'f1', name: 'Foyer de Sam et Léa' } }

const TITRES = [
  'Curry de poulet au lait de coco',
  'Gratin de chou-fleur',
  'Salade de lentilles',
  'Écrasé de patates douces',
  'Risotto aux champignons',
  'Soupe de potiron',
  'Tajine de légumes',
  'Bœuf aux carottes',
  'Pâtes au pesto',
  'Omelette aux herbes',
  'Chili sin carne',
  'Quiche lorraine',
]

const recette = (rang: number, titres = TITRES) => ({
  id: `00000000-0000-4000-8000-${String(rang + 1).padStart(12, '0')}`,
  title: titres[rang],
  // Une sur deux a sa photo : les deux vignettes se côtoient dans la grille.
  image_id: rang % 2 === 0 ? `00000000-0000-4000-8000-${String(rang + 1).padStart(8, '0')}aaaa` : null,
  active_min: [15, 70, 25, 40][rang % 4],
  kcal: [480, 540, 1_120, 390][rang % 4],
  protein_g: 30,
  freezable: null,
  missing_count: [0, 2, 1][rang % 3],
  provenance: 'catalogue',
})

// Une « photo » faite main, servie par le relais des images comme le ferait l'API.
const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><defs><linearGradient id="g" x2="1" y2="1">
<stop offset="0" stop-color="#e9a23b"/><stop offset="1" stop-color="#b5452a"/></linearGradient></defs><rect width="4" height="3" fill="url(#g)"/></svg>`

async function simuleLApi(context: BrowserContext, titres = TITRES) {
  const lectures: string[] = []
  await context.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/me') return route.fulfill({ json: MOI })
    if (url.pathname.startsWith('/api/v1/images/')) return route.fulfill({ contentType: 'image/svg+xml', body: PHOTO })
    if (url.pathname === '/api/v1/recipes') {
      lectures.push(url.search)
      const debut = Number(url.searchParams.get('cursor') ?? 0)
      const toutes = url.searchParams.get('q') === 'zzz' ? [] : titres.map((_, rang) => recette(rang, titres))
      const items = toutes.slice(debut, debut + 10)
      return route.fulfill({ json: { items, next_cursor: debut + 10 < toutes.length ? String(debut + 10) : null } })
    }
    // Une vignette qui prend le focus précharge sa fiche (préchargement « intent » du routeur) ; la fiche ne s'ouvre pas ici.
    const lue = titres.findIndex((_, rang) => url.pathname === `/api/v1/recipes/${recette(rang, titres).id}`)
    if (lue !== -1) return route.fulfill({ json: recette(lue, titres) })
    if (url.pathname in QUIET_POPOTE) return route.fulfill({ json: QUIET_POPOTE[url.pathname] })
    return route.fulfill({ status: 404, contentType: PROBLEME, json: { title: 'x', code: 'introuvable' } })
  })
  return lectures
}

async function pose(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  // Les vignettes arrivent en grandissant : on mesure une fois posées.
  await page.waitForFunction(() => document.querySelector('[data-entree="en-cours"]') === null)
}

/** La cible qu'on touche : celle d'un lien étendu par son `::after` (le titre d'une vignette) est le bloc qu'il recouvre. */
async function tropPetits(page: Page) {
  return page.locator(CONTROLES).evaluateAll((elements) =>
    elements
      .map((element) => ({
        nom: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName,
        boite: (getComputedStyle(element, '::after').position === 'absolute' && element instanceof HTMLElement
          ? element.offsetParent!
          : element
        ).getBoundingClientRect(),
      }))
      .filter(({ nom, boite }) => nom !== 'Aller au contenu' && boite.width > 0 && (boite.height < 44 || boite.width < 44))
      .map(({ nom, boite }) => `${nom} ${Math.round(boite.width)}×${Math.round(boite.height)}`),
  )
}

test.use({ serviceWorkers: 'block' })

test('la liste : dix vignettes, photos et carrés, filtres et page suivante ; 44 px, rien ne déborde, aucune violation axe', async ({
  page,
  context,
}, info) => {
  const lectures = await simuleLApi(context)
  await page.goto('/recettes')
  const liste = page.getByRole('list', { name: 'Les recettes' })
  await expect(liste.getByRole('listitem')).toHaveCount(10)
  await pose(page)
  await page.waitForFunction(() => [...document.images].every((image) => image.complete))
  // Deux colonnes au téléphone, cinq au PC (§ 15) ; et rien ne sort de sa vignette.
  const colonnes = await liste.getByRole('listitem').evaluateAll((vignettes) => {
    const haut = vignettes[0]!.getBoundingClientRect().top
    return vignettes.filter((vignette) => vignette.getBoundingClientRect().top === haut).length
  })
  expect(colonnes).toBe(page.viewportSize()!.width >= 900 ? 5 : 2)
  const debordent = await liste.locator('article').evaluateAll((vignettes) =>
    vignettes.flatMap((vignette) => {
      const boite = vignette.getBoundingClientRect()
      return [...vignette.querySelectorAll('*')]
        .filter((element) => element.getBoundingClientRect().right > boite.right + 0.5)
        .map((element) => element.textContent)
    }),
  )
  expect(debordent).toEqual([])
  // Toucher la photo d'une vignette, c'est toucher le lien de son titre : toute la vignette ouvre la fiche.
  const photosHorsDuLien = await liste.locator('article').evaluateAll(
    (vignettes) =>
      vignettes.filter((vignette) => {
        vignette.scrollIntoView({ block: 'center' })
        const { left, top, width, height } = vignette.firstElementChild!.getBoundingClientRect()
        return document.elementFromPoint(left + width / 2, top + height / 2) !== vignette.querySelector('a')
      }).length,
  )
  expect(photosHorsDuLien).toBe(0)
  expect(await tropPetits(page)).toEqual([])
  await expectNoHorizontalScroll(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'liste.png')

  // Au clavier : la suite ajoutée, le bouton disparu, le focus passe à la première vignette ajoutée, pas en haut de la page.
  await page.getByRole('button', { name: 'Voir la suite' }).focus()
  await page.keyboard.press('Enter')
  await expect(liste.getByRole('listitem')).toHaveCount(12)
  await expect(page.getByRole('button', { name: 'Voir la suite' })).toHaveCount(0)
  await expect(liste.getByRole('listitem').nth(10).getByRole('link')).toBeFocused()

  await page.getByRole('button', { name: 'Avec mon frigo' }).click()
  await expect(page).toHaveURL(/filters=/)
  await expect(liste.getByRole('listitem')).toHaveCount(10)
  expect(lectures.at(-1)).toBe('?filters=with_fridge')
  await pose(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'filtre.png')
})

test('un mot plus large que sa vignette se coupe là où le navigateur met un trait d’union, jamais au milieu d’une syllabe sans trait', async ({
  page,
  context,
}, info) => {
  await simuleLApi(context, ['Gratin hyperprotéiné façon brandade', 'Bœuf sauce worcestershire', 'Gâteau anticonstitutionnellement moelleux'])
  await page.goto('/recettes')
  const liste = page.getByRole('list', { name: 'Les recettes' })
  await expect(liste.getByRole('listitem')).toHaveCount(3)
  await pose(page)
  const coupesSansTrait = await liste.getByRole('heading').evaluateAll((titres) =>
    titres.flatMap((titre) => {
      const marcheur = document.createTreeWalker(titre, NodeFilter.SHOW_TEXT)
      const coupes: string[] = []
      for (let noeud = marcheur.nextNode(); noeud !== null; noeud = marcheur.nextNode()) {
        if (getComputedStyle(noeud.parentElement!).hyphens === 'auto') continue
        for (const mot of (noeud.textContent ?? '').matchAll(/\S+/g)) {
          const etendue = document.createRange()
          etendue.setStart(noeud, mot.index)
          etendue.setEnd(noeud, mot.index + mot[0].length)
          if (new Set([...etendue.getClientRects()].filter((boite) => boite.width > 0).map((boite) => Math.round(boite.top))).size > 1) coupes.push(mot[0])
        }
      }
      return coupes
    }),
  )
  expect(coupesSansTrait).toEqual([])
  await capture(page, info, 'titres-longs.png')
})

test('rien ne correspond : Popote le dit dans sa bulle, et la page passe axe', async ({ page, context }, info) => {
  await simuleLApi(context)
  await page.goto('/recettes?q=zzz')
  await expect(page.getByText('Rien ne correspond.')).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Cherche une recette, un ingrédient' })).toHaveValue('zzz')
  await pose(page)
  expect((await new AxeBuilder({ page }).withTags(BALISES).analyze()).violations).toEqual([])
  await capture(page, info, 'vide.png')
})
