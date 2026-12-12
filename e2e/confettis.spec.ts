import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { test, expect } from './garde.ts'
import { ouvreLeBanc, tabJusqua } from './banc.ts'
import { TEMPS_PAR_TEST, avance, figeLHorloge, installeLHorloge } from './horloge.ts'

test.describe.configure({ timeout: TEMPS_PAR_TEST })

const SCENE = '[data-cas="Touche le bouton : confettis et joie"]'
const BOUTON = `${SCENE} .bouton`
const MARMITE = `${SCENE} .marmite`

interface Image {
  /** Les particules en vol à cette image. */
  nombre: number
  /** Leur écart moyen à l'origine du jet (160 × 240 px dans la scène), en px. */
  ecart: number
  opacite: number
  calque: boolean
}

interface Jet {
  images: Image[]
  /** Combien de temps le calque est resté, en ms depuis l'appui. */
  duree: number
  couleurs: string[]
  jetons: string[]
  /** La première image où des particules sont là : leur nombre. */
  depart: number
}

/** Le temps de la page entre deux relevés, en ms. */
const PAS = 32
/** Au-delà, le jet ne finit pas : le relevé s'arrête et la durée reste inconnue. */
const LIMITE = 5000

/** Les cinq jetons franches, lus tels que le navigateur les rend (une pastille d'essai : `var(--color-…)` devient `rgb(…)`). */
const lesJetons = (page: Page) =>
  page.evaluate(() =>
    ['tomate', 'jaune', 'menthe', 'ciel', 'rose'].map((nom) => {
      const essai = document.createElement('i')
      essai.style.background = `var(--color-${nom})`
      document.body.append(essai)
      const couleur = getComputedStyle(essai).backgroundColor
      essai.remove()
      return couleur
    }),
  )

/** Ce que le navigateur fait des particules à cet instant de la page. */
const releveLesParticules = (page: Page) =>
  page.evaluate((scene) => {
    const racine = document.querySelector(scene)!.querySelector('.scene')!
    const cadre = racine.getBoundingClientRect()
    const particules = [...racine.querySelectorAll<HTMLElement>('.confetti')]
    let ecart = 0
    let opacite = 0
    const couleurs: string[] = []
    for (const p of particules) {
      const boite = p.getBoundingClientRect()
      ecart += Math.hypot(boite.left + boite.width / 2 - (cadre.left + 3 + 160), boite.top + boite.height / 2 - (cadre.top + 3 + 240))
      opacite += Number(getComputedStyle(p).opacity)
      couleurs.push(getComputedStyle(p).backgroundColor)
    }
    return {
      image: { nombre: particules.length, ecart: particules.length ? ecart / particules.length : 0, opacite: particules.length ? opacite / particules.length : 0, calque: racine.querySelector('.confetti-calque') !== null },
      couleurs,
      maintenant: performance.now(),
    }
  }, SCENE)

/** Appuie sur le bouton (`appuis` fois, de suite) et relève, toutes les `PAS` ms de la page, ce que le navigateur fait des particules jusqu'à leur disparition. */
async function leJet(page: Page, appuis = 1): Promise<Jet> {
  const debut = await page.evaluate(
    ({ bouton, appuis: fois }) => {
      const maintenant = performance.now()
      for (let i = 0; i < fois; i++) document.querySelector<HTMLButtonElement>(bouton)!.click()
      return maintenant
    },
    { bouton: BOUTON, appuis },
  )
  // React rend le calque par l'ordonnanceur du navigateur, non par l'horloge de la page : on attend qu'il soit là avant de faire avancer le temps.
  await expect(page.locator(`${SCENE} .confetti-calque`)).toBeAttached()
  const images: Image[] = []
  const couleurs = new Set<string>()
  let duree = Number.NaN
  let depart = 0
  for (let ecoule = 0; ecoule < LIMITE && Number.isNaN(duree); ecoule += PAS) {
    await avance(page, PAS)
    const vu = await releveLesParticules(page)
    images.push(vu.image)
    for (const couleur of vu.couleurs) couleurs.add(couleur)
    if (vu.image.nombre > 0 && depart === 0) depart = vu.image.nombre
    if (!vu.image.calque && depart > 0) duree = vu.maintenant - debut
  }
  return { images, duree, couleurs: [...couleurs], jetons: await lesJetons(page), depart }
}

test.beforeEach(async ({ page }) => {
  await installeLHorloge(page)
  await ouvreLeBanc(page)
  await page.locator(SCENE).scrollIntoViewIfNeeded()
  await figeLHorloge(page)
})

test('un appui lance trente particules qui partent de l’origine, s’en écartent en s’effaçant, puis le calque s’en va', async ({ page }) => {
  await expect(page.locator(`${SCENE} .confetti-calque`)).toHaveCount(0)
  const { images, duree, depart } = await leJet(page)
  expect(depart, 'trente particules à la première image').toBe(30)
  const vues = images.filter((i) => i.nombre > 0)
  // Les premières images : à côté de l'origine ; les dernières : loin (la retombée les ramène sous l’origine : 150 px en moyenne), et presque effacées.
  const plusLoin = Math.max(...vues.map((i) => i.ecart))
  // « Près de l'origine » se mesure à ce qu'elles font ensuite, non à un nombre de pixels : sur une machine chargée la première image relevée vient tard.
  expect(vues[0]!.ecart, 'elles partent de l’origine').toBeLessThan(plusLoin * 0.8)
  expect(plusLoin, 'elles s’écartent').toBeGreaterThan(100)
  // Les vols durent de 1,4 à 2 s : les particules s'en vont l'une après l'autre, non toutes ensemble (une retirée avec la première finie couperait le jet à 1,4 s).
  expect(vues.some((i) => i.nombre < 30), 'elles ne s’en vont pas toutes ensemble').toBe(true)
  expect(vues[0]!.opacite, 'entières au départ').toBeGreaterThan(0.8)
  expect(vues.at(-1)!.opacite, 'presque effacées à la fin').toBeLessThan(0.4)
  // 1,4 à 2 s de vol ; la marge dit seulement qu'elles ne restent pas.
  expect(duree, 'le jet dure ce que dit la référence').toBeGreaterThan(1300)
  expect(duree, 'et il finit').toBeLessThan(4000)
  await expect(page.locator(`${SCENE} .confetti-calque`)).toHaveCount(0)
})

test('les cinq couleurs sont celles des jetons franches, et aucune autre', async ({ page }) => {
  const { couleurs, jetons } = await leJet(page)
  expect([...couleurs].sort()).toEqual([...jetons].sort())
})

test('le calque est décoratif : caché, hors du clavier, et le toucher le traverse jusqu’au bouton', async ({ page }) => {
  await page.evaluate((bouton) => void document.querySelector<HTMLButtonElement>(bouton)!.click(), BOUTON)
  const calque = page.locator(`${SCENE} .confetti-calque`)
  await expect(calque).toHaveAttribute('aria-hidden', 'true')
  const etat = await calque.evaluate((noeud, bouton) => {
    const cible = document.querySelector(bouton)!.getBoundingClientRect()
    const dessus = document.elementsFromPoint(cible.left + cible.width / 2, cible.top + cible.height / 2)
    return {
      evenements: getComputedStyle(noeud).pointerEvents,
      tabindex: noeud.getAttribute('tabindex'),
      role: noeud.getAttribute('role'),
      dansLaPile: dessus.some((e) => e === noeud || noeud.contains(e)),
      premier: dessus[0]?.closest('.bouton') !== null,
    }
  }, BOUTON)
  expect(etat).toEqual({ evenements: 'none', tabindex: null, role: null, dansLaPile: false, premier: true })
})

test('un second appui pendant le jet n’ajoute rien, et la marmite a retombé quand il finit', async ({ page }) => {
  const { images } = await leJet(page, 2)
  expect(Math.max(...images.map((i) => i.nombre)), 'un seul jet de trente').toBe(30)
  // Le jet fini (≈ 2 s), la joie (1,4 s) l'est aussi : React rend ce retour au repos après les minuteurs.
  await expect(page.locator(MARMITE)).toHaveAttribute('data-etat', 'repos')
})

test('la marmite est en joie pendant le jet', async ({ page }) => {
  await page.evaluate((bouton) => void document.querySelector<HTMLButtonElement>(bouton)!.click(), BOUTON)
  await expect(page.locator(MARMITE)).toHaveAttribute('data-etat', 'joie')
  await expect(page.locator(`${SCENE} .confetti`).first()).toBeAttached()
})

test('au clavier : Tab jusqu’au bouton, Entrée fête, et le focus reste sur le bouton', async ({ page }) => {
  await tabJusqua(page, `${BOUTON}`)
  await page.keyboard.press('Enter')
  await expect(page.locator(`${SCENE} .confetti`)).toHaveCount(30)
  await expect(page.locator(BOUTON)).toBeFocused()
})

test('en vol, la scène n’a aucune violation WCAG A et AA', async ({ page }) => {
  await page.evaluate((bouton) => void document.querySelector<HTMLButtonElement>(bouton)!.click(), BOUTON)
  await expect(page.locator(`${SCENE} .confetti-calque`)).toHaveCount(1)
  await page.clock.resume() // l'analyse d'axe attend des minuteurs que l'horloge arrêtée ne rend jamais
  const { violations } = await new AxeBuilder({ page })
    .include(SCENE)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(['color-contrast']) // les particules passent sur le texte, qui bouge : le contraste du repos est mesuré par le banc
    .analyze()
  expect(violations.map((v) => v.id)).toEqual([])
})

test.describe('en mouvement réduit', () => {
  test.use({ reducedMotion: 'reduce' })

  test('aucune particule ne part, pas même un instant ; la marmite fête quand même', async ({ page }) => {
    // Un observateur posé AVANT l'appui : une particule qui n'aurait vécu qu'un instant (Motion la retire vite en mouvement réduit) le laisserait aussi.
    await page.evaluate(() => {
      const fenetre = window as unknown as { confettisVus: number }
      fenetre.confettisVus = 0
      new MutationObserver((lots) => {
        for (const lot of lots) {
          for (const n of lot.addedNodes) {
            if (n instanceof HTMLElement && (n.matches('.confetti, .confetti-calque') || n.querySelector('.confetti'))) fenetre.confettisVus += 1
          }
        }
      }).observe(document.body, { subtree: true, childList: true })
    })
    await page.evaluate((bouton) => void document.querySelector<HTMLButtonElement>(bouton)!.click(), BOUTON)
    await expect(page.locator(MARMITE)).toHaveAttribute('data-etat', 'joie')
    await avance(page, 400)
    expect(await page.evaluate(() => (window as unknown as { confettisVus: number }).confettisVus), 'particules ou calque apparus').toBe(0)
  })
})
