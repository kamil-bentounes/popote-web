import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Browser, Page } from '@playwright/test'
import { test } from '../garde.ts'
import { settle } from '../parcours/journey.ts'

const ROOT = resolve(import.meta.dirname, '../..')
export const REFERENCES = resolve(ROOT, '.design/cuisiner/captures')

/** Les captures de référence du monde Cuisiner (spec, critère 25) que `cuisiner.captures.spec.ts` prend à côté de l'appli. */
export const CAPTURED = [
  '01-menu',
  '02-menu-dix',
  '03-menu-propose',
  '04-menu-cartes',
  '05-menu-resume',
  '06-menu-boutons',
  '08-menu-valide',
  '09-choisir',
  '10-choisir-frigo',
  '11-choisir-fiche',
  '12-choisir-fiche-etapes',
  '13-choisir-fiche-6',
  '14-choisir-dix',
  '29-courses',
  '30-courses-deux',
  '31-courses-lea',
  '32-courses-pas-trouve',
  '33-courses-surgele',
  '34-courses-cascade',
  '35-courses-retirer',
  '36-courses-retire',
  '37-courses-reste',
  '38-courses-fin',
  '44-plan',
  '48-plan-resultat',
  '49-plan-optimise',
  '50-plan-complet',
  '51-plan-seul',
  '52-plan-deux',
  '53-plan-compte',
  '55-cuisine',
  '56-cuisine-fait',
  '57-cuisine-voix',
  '58-cuisine-minuteur',
  '59-cuisine-question',
  '60-cuisine-reponse',
  '61-cuisine-avance',
  '62-cuisine-dring',
  '63-cuisine-suite',
  '64-cuisine-cuit',
  '65-imprevu',
  '66-imprevu-bulle',
  '67-imprevu-plan',
  '68-imprevu-souci',
  '69-imprevu-pause',
  '70-ranger',
  '71-ranger-pese',
  '72-ranger-cuisson',
  '73-ranger-glisse',
  '74-ranger-cinq',
  '75-ranger-range',
  '76-ranger-session',
  '77-ranger-pouce',
  '78-pc',
] as const
type Captured = (typeof CAPTURED)[number]

/**
 * Les autres références, que l'appli ne peut pas encore montrer, et pourquoi. Une référence nouvelle, ni capturée ni écrite ici, fait
 * échouer le test.
 */
export const NOT_CAPTURED: Readonly<Record<string, string>> = {
  '07-menu-gratin': '« Le dire » au menu proposé (« Sans soupe ») : le web ne l’a pas encore livré (MenuDemand.phrase)',
  '15-recette': 'ajouter sa recette (M5) : les routes de lecture des recettes ne sont pas encore dans l’API',
  '16-recette-feuille': 'ajouter sa recette (M5)',
  '17-recette-photo': 'ajouter sa recette (M5)',
  '18-recette-ticket': 'ajouter sa recette (M5)',
  '19-recette-parts': 'ajouter sa recette (M5)',
  '20-recette-creme': 'ajouter sa recette (M5)',
  '21-recette-calcule': 'ajouter sa recette (M5)',
  '22-recette-gardee': 'ajouter sa recette (M5)',
  '23-recette-session': 'ajouter sa recette (M5)',
  '24-inventer': 'inventer une recette (M5)',
  '25-inventer-fiche': 'inventer une recette (M5)',
  '26-inventer-skyr': 'inventer une recette (M5)',
  '27-inventer-boutons': 'inventer une recette (M5)',
  '28-inventer-gardee': 'inventer une recette (M5)',
  '39-ticket': '« C’était ces courses ? » (M14a, #379) n’est pas encore dans cette pile',
  '40-ticket-prix': 'le coût par part (M14a, #379) n’est pas encore dans cette pile',
  '41-ticket-scan': '« Scanner le ticket » : aucune route de lecture du ticket dans l’API',
  '42-ticket-lu': '« Scanner le ticket » : aucune route de lecture du ticket dans l’API',
  '43-ticket-fin': '« Scanner le ticket » : aucune route de lecture du ticket dans l’API',
  '45-plan-vol': 'une image du vol des briques vers la frise : un mouvement, que PlanStep.test.tsx vérifie',
  '46-plan-vol-suite': 'une image du vol des briques vers la frise : un mouvement, que PlanStep.test.tsx vérifie',
  '47-plan-fusion': 'une image du vol des briques vers la frise : un mouvement, que PlanStep.test.tsx vérifie',
  '54-plan-toque': 'la marmite coiffée d’une toque au départ : le système n’a pas cet état (ui/etatsMarmite.ts)',
  '79-pc-reponse': '« Et si on commence à 11 h 30 ? » au plan : la réponse de l’API (S11c, popote-api #892) n’est pas encore là',
}

/** Un pixel compte comme différent quand l'un de ses canaux s'écarte de plus de 10 % : l'anticrénelage seul ne compte pas. */
const CHANNEL_TOLERANCE = 26

/**
 * La part des pixels qui diffèrent entre deux PNG de même taille, mesurée par le navigateur (aucune dépendance de plus), dans une page
 * vierge, hors de la page gardée : `null` si les tailles diffèrent.
 */
async function differenceRatio(browser: Browser, shot: Buffer, reference: Buffer) {
  const page = await browser.newPage()
  try {
    return await page.evaluate(
      async ([shotBase64, referenceBase64, tolerance]) => {
        const pixels = async (base64: string) => {
          const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')!
          context.drawImage(bitmap, 0, 0)
          return context.getImageData(0, 0, bitmap.width, bitmap.height)
        }
        const [ours, theirs] = await Promise.all([pixels(shotBase64), pixels(referenceBase64)])
        if (ours.width !== theirs.width || ours.height !== theirs.height) return null
        let different = 0
        for (let index = 0; index < ours.data.length; index += 4) {
          for (let channel = 0; channel < 3; channel += 1) {
            if (Math.abs(ours.data[index + channel]! - theirs.data[index + channel]!) > tolerance) {
              different += 1
              break
            }
          }
        }
        return different / (ours.width * ours.height)
      },
      [shot.toString('base64'), reference.toString('base64'), CHANNEL_TOLERANCE] as const,
    )
  } finally {
    await page.close()
  }
}

/**
 * La capture de l'écran, ce qu'en montre la fenêtre, en pixels CSS comme la référence `name`, rangée dans
 * `captures/cuisiner/<projet>/` à côté d'elle (`<nom>.reference.png`) et de l'écart mesuré (`<nom>.ecart.json`, aussi noté au
 * rapport). L'écart ne fait pas échouer le test : la session de design le juge, comme pour les autres mondes (`capturesOf`). Rien en
 * WebKit : il injecte une feuille de style à chaque capture, que la CSP refuse.
 */
export async function captureNextToReference(page: Page, name: Captured) {
  if (page.context().browser()?.browserType().name() === 'webkit') return
  const info = test.info()
  const folder = resolve(ROOT, 'captures', 'cuisiner', info.project.name)
  await mkdir(folder, { recursive: true })
  await settle(page)
  const shot = await page.screenshot({ path: resolve(folder, `${name}.png`), scale: 'css', animations: 'disabled', caret: 'initial' })
  const referencePath = resolve(REFERENCES, `${name}.png`)
  await copyFile(referencePath, resolve(folder, `${name}.reference.png`))
  const ratio = await differenceRatio(page.context().browser()!, shot, await readFile(referencePath))
  await writeFile(resolve(folder, `${name}.ecart.json`), JSON.stringify({ ratio }))
  info.annotations.push({
    type: 'écart',
    description: `${name} : ${ratio === null ? 'tailles différentes' : `${(ratio * 100).toFixed(1)} %`}`,
  })
}
