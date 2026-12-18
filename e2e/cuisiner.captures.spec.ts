import { readdir } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { http, HttpResponse } from 'msw'
import { euros } from './aides/budget-poser.ts'
import { CAPTURED, captureNextToReference, NOT_CAPTURED, REFERENCES } from './aides/captures-cuisiner.ts'
import {
  API,
  connect,
  fresh,
  household,
  LEA,
  menuItem,
  menus,
  proposal,
  recipeId,
  retained,
  SAM,
  session,
  sessionId,
  shopping,
  titleOf,
} from './aides/cuisiner.ts'
import { dressingAndStoring } from './aides/dresser-et-ranger.ts'
import {
  alarm,
  box,
  bubbleSaying,
  cardSaying,
  check,
  deviceSpeech,
  dressingCard,
  EXAMPLE,
  inKitchen,
  kitchenOf,
  lineRow,
  OVEN_TIMER,
  secondPhone,
  storingOf,
  swipe,
  toStore,
} from './aides/ecrans-cuisiner.ts'
import { COOK, kitchen, plan, STEPS } from './aides/plan-et-cuisine.ts'
import { expect, test } from './garde.ts'
import { BUDGET } from './parcours/today-world.ts'

// Le critère 25 du monde Cuisiner : chaque écran de `.design/cuisiner/captures` est capturé dans l'appli, au même moment du parcours,
// à côté de sa référence ; l'écart est mesuré et rapporté, la session de design le juge. Les écrans du téléphone se prennent au
// téléphone (390 × 844), celui du PC à la taille de sa référence.

test.use({ serviceWorkers: 'block' })

const phoneOnly = () => test.skip(test.info().project.name !== 'telephone', 'les références du téléphone sont en 390 × 844')
const planOf = (id: string) => `/cuisiner/session/${id}/plan`

test('chaque référence du monde Cuisiner est capturée, ou dit pourquoi elle ne l’est pas encore', async () => {
  const references = (await readdir(REFERENCES)).filter((file) => file.endsWith('.png')).map((file) => file.slice(0, -'.png'.length))
  const notCaptured = Object.keys(NOT_CAPTURED)
  expect(CAPTURED.filter((name) => notCaptured.includes(name))).toEqual([])
  expect([...CAPTURED, ...notCaptured].sort()).toEqual(references.sort())
})

test('le menu proposé, validé, puis les courses à deux', async ({ page, browser }, info) => {
  phoneOnly()
  const unexpected: string[] = []
  const api = household([])
  const proposed = proposal(0, [
    menuItem(1, 4, { code: 'freezes_well' }),
    menuItem(2, 4, { code: 'protein', grams: 38 }),
    menuItem(3, 2, { code: 'never_tried', minutes: 10 }),
  ])
  const list = shopping(api)
  const money = bank()
  await connect(page, SAM, [...money.handlers, ...api.handlers, ...menus(api, [proposed]), ...list, ...receipt()], unexpected)
  await page.goto('/cuisiner/nouvelle')
  await captureNextToReference(page, '01-menu')
  await page.getByRole('button', { name: '10', exact: true }).click()
  await captureNextToReference(page, '02-menu-dix')
  await page.getByRole('button', { name: 'Propose-moi' }).scrollIntoViewIfNeeded()
  await captureNextToReference(page, '03-menu-propose')

  // Popote cherche tant que la proposition n'est pas revenue.
  let answer = () => {}
  const answered = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/menu-proposals', async (route) => {
    await answered
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Propose-moi' }).click()
  await expect(page.getByText('Je regarde ton frigo, vos objectifs, ce que vous avez aimé…')).toBeVisible()
  await captureNextToReference(page, '04-menu-cartes')
  answer()
  await expect(page.getByRole('list', { name: 'Le menu proposé' }).getByRole('listitem')).toHaveCount(3)
  await captureNextToReference(page, '05-menu-resume')
  await page.getByRole('button', { name: 'Ça me va' }).scrollIntoViewIfNeeded()
  await captureNextToReference(page, '06-menu-boutons')
  await page.getByRole('button', { name: 'Ça me va' }).click()
  await expect(page.getByText('Menu validé', { exact: true })).toBeVisible()
  await captureNextToReference(page, '08-menu-valide')

  await expect(page).toHaveURL('/courses')
  await captureNextToReference(page, '29-courses')
  await check(page, 'Courge butternut', 'Pois chiches')
  await captureNextToReference(page, '30-courses-deux')

  const lea = await secondPhone(browser, info)
  await connect(lea.page, LEA, [...api.handlers, ...list], unexpected)
  await lea.page.goto('/courses')
  await check(lea.page, 'Pâtes à lasagnes')
  await captureNextToReference(lea.page, '31-courses-lea')
  await lea.context.close()
  expect(lea.problems).toEqual([])

  await page.reload()
  await swipe(lineRow(page, 'Épinards'), -120)
  const notFound = page.getByRole('dialog', { name: 'Pas d’épinards ?' })
  await expect(notFound).toBeVisible()
  await captureNextToReference(page, '32-courses-pas-trouve')
  await notFound.getByRole('button', { name: 'Remplacer' }).click()
  await expect(notFound.getByRole('button', { name: 'D’accord' })).toBeVisible()
  await captureNextToReference(page, '33-courses-surgele')
  await notFound.getByRole('button', { name: 'D’accord' }).click()
  await check(page, 'Épinards surgelés')
  await captureNextToReference(page, '34-courses-cascade')

  await swipe(lineRow(page, 'Ricotta'), 120)
  const removing = page.getByRole('dialog', { name: `Sans ricotta, pas de ${titleOf(1).toLowerCase()}.` })
  await expect(removing).toBeVisible()
  await captureNextToReference(page, '35-courses-retirer')
  await removing.getByRole('button', { name: 'Oui' }).click()
  await expect(box(page, 'Ricotta')).toHaveCount(0)
  await captureNextToReference(page, '36-courses-retire')

  await page.getByRole('button', { name: 'J’ai fini' }).click()
  const left = page.getByRole('dialog').filter({ hasText: 'On en fait quoi ?' })
  await expect(left).toBeVisible()
  await captureNextToReference(page, '37-courses-reste')
  await left.getByRole('button', { name: 'Je repasserai' }).click()
  await expect(bubbleSaying(page, 'On peut cuisiner !')).toBeVisible()
  await captureNextToReference(page, '38-courses-fin')

  // La banque voit l'achat de la veille une fois les courses faites : la liste relue le propose, « Oui » dit le coût par part.
  money.spend()
  await page.reload()
  const purchases = page.getByRole('list', { name: 'Les achats de la banque' })
  await expect(purchases).toContainText('hier : c’était ces courses ?')
  await captureNextToReference(page, '39-ticket')
  await purchases.getByRole('button', { name: 'Oui' }).click()
  await expect(purchases).toContainText('de courses par part. Courses :')
  await captureNextToReference(page, '40-ticket-prix')

  // Le ticket se lit tant que la lecture n'est pas revenue.
  let read = () => {}
  const readingDone = new Promise<void>((resolve) => (read = resolve))
  await page.route('**/receipt-readings', async (route) => {
    await readingDone
    await route.fallback()
  })
  await page.getByRole('link', { name: 'Scanner le ticket pour apprendre les prix' }).click()
  await takeReceiptPhoto(page)
  await expect(bubbleSaying(page, 'Je lis le ticket…')).toBeVisible()
  await captureNextToReference(page, '41-ticket-scan')
  read()
  await expect(bubbleSaying(page, '4 lignes reconnues. Une à vérifier.')).toBeVisible()
  await captureNextToReference(page, '42-ticket-lu')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('button', { name: 'Enregistré' })).toBeVisible()
  await captureNextToReference(page, '43-ticket-fin')
  expect(unexpected).toEqual([])
})

/**
 * La banque de la maquette : 61,80 € au supermarché la veille du Budget (le 13), proposés à la session une fois les courses faites
 * (`spend`), puis à personne une fois rattachés ; « Oui » rend 6,18 € par part, et le Budget dit le poste Courses du mois.
 */
function bank() {
  let spent = false
  let linked = false
  const purchase = {
    operation_id: '00000000-0000-4000-9000-000000000001',
    day: '2026-11-12',
    merchant_code: 'supermarche_du_centre',
    amount_cents: 6_180,
  }
  const groceries = {
    charge_id: '00000000-0000-4000-8000-0000000000c1',
    label: 'Courses',
    spent: euros(32_400),
    planned: euros(70_000),
    over_by: null,
  }
  return {
    handlers: [
      // Rien à proposer : la question passe au foyer, qui ne propose rien.
      http.get(`${API}/cooking-sessions/:id/cost-candidates`, () =>
        spent && !linked ? fresh({ items: [purchase], speakable: false }) : undefined,
      ),
      http.post(`${API}/cooking-sessions/:id/cost-links`, ({ params }) => {
        linked = true
        return fresh({ session_id: String(params.id), cost: { cents_per_part: 618, approximate: false, speakable: false } })
      }),
      http.get(`${API}/me/budget`, () => fresh({ ...BUDGET, posts: [groceries] })),
    ],
    spend: () => {
      spent = true
    },
  }
}

/** Le ticket de la maquette, lu puis enregistré une fois. */
function receipt() {
  const line = (label: string, price_cents: number | null, food_id: string | null = null, needs_check = false) =>
    ({ label, quantity: null, unit: null, price_cents, food_id, line_key: null, needs_check, confidence: 0.9 })
  const draft = {
    id: '00000000-0000-4000-a000-0000000000a1',
    version: 1,
    expires_at: '2026-11-22T10:00:00Z',
    receipt_id: null,
    store: 'Supermarché du Centre',
    total_cents: 6_180,
    needs_check: false,
    lines: [
      line('CHOU-FLEUR 1KG', 249, 'f1'),
      line('CUISSE POULET 800G', 690, 'f2'),
      line('EMMENTAL 200G', 135, 'f3'),
      line('LASAGNES 500G', 189, 'f4'),
      line('EPIN.SURG 600G', 295, null, true),
      line('BEURRE DEMI-SEL', null),
      line('PARMESAN 80G', null),
    ],
  }
  const receiptId = '00000000-0000-4000-a000-0000000000a2'
  return [
    http.post(`${API}/receipt-readings`, () => HttpResponse.json(draft, { status: 201, headers: { ETag: '"v1"' } })),
    http.post(`${API}/receipts`, () => HttpResponse.json({ receipt_id: receiptId }, { status: 201 })),
  ]
}

/** Une photo que le navigateur sait décoder : l'écran la réduit avant de l'envoyer. */
async function takeReceiptPhoto(page: Page) {
  const pixels = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(600, 1200)
    canvas.getContext('2d')!.fillRect(0, 0, 600, 1200)
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
  })
  await page.locator('input[type="file"]').setInputFiles({ name: 'IMG_0002.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(pixels) })
}

test('choisir soi-même : le compteur, « Avec mon frigo », la fiche, puis 10 parts sur 10', async ({ page }) => {
  phoneOnly()
  const unexpected: string[] = []
  const api = household([session(1, { recipes: [retained(1, 4)], retained_servings: 4 })])
  await connect(page, SAM, api.handlers, unexpected)
  const menu = `/cuisiner/session/${sessionId(1)}/menu`
  const withFridge = page.getByRole('button', { name: 'Avec mon frigo' })
  await page.goto(menu)
  await expect(page.getByText('4 / 10 parts')).toBeVisible()
  await captureNextToReference(page, '09-choisir')
  await withFridge.click()
  await expect(withFridge).toHaveAttribute('aria-pressed', 'true')
  await captureNextToReference(page, '10-choisir-frigo')

  await page.goto(`/recettes/${recipeId(2)}`)
  await expect(page.getByRole('heading', { level: 1, name: titleOf(2) })).toBeVisible()
  await captureNextToReference(page, '11-choisir-fiche')
  await page.getByRole('list', { name: 'Étapes' }).scrollIntoViewIfNeeded()
  await captureNextToReference(page, '12-choisir-fiche-etapes')

  await page.goto(menu)
  await page.getByRole('button', { name: `Ajouter « ${titleOf(2)} » au menu` }).click()
  await page.getByRole('button', { name: `Une part de plus pour « ${titleOf(2)} »` }).click()
  await page.getByRole('button', { name: `Une part de plus pour « ${titleOf(2)} »` }).click()
  await expect(page.getByText('10 / 10 parts')).toBeVisible()
  await captureNextToReference(page, '13-choisir-fiche-6')
  await withFridge.click()
  await expect(withFridge).toHaveAttribute('aria-pressed', 'true')
  await captureNextToReference(page, '14-choisir-dix')
  expect(unexpected).toEqual([])
})

const cooks = (page: Page) => page.getByRole('region', { name: 'Les cuisiniers' })

test('le plan : qui cuisine, le plan à deux, seul, puis le décompte', async ({ page }) => {
  phoneOnly()
  const unexpected: string[] = []
  const api = household([session(1, { state: 'ready', recipes: EXAMPLE })])
  await connect(page, SAM, [...api.handlers, ...plan(api, sessionId(1)).handlers], unexpected)
  await page.clock.install()
  await page.goto(planOf(sessionId(1)))
  await expect(page.getByRole('button', { name: 'Préparer le plan' })).toBeVisible()
  await captureNextToReference(page, '44-plan')

  await page.getByRole('button', { name: 'Préparer le plan' }).click()
  await expect(bubbleSaying(page, 'à deux')).toBeVisible()
  await captureNextToReference(page, '48-plan-resultat')
  await page.getByRole('list', { name: 'Les étapes, dans l’ordre' }).scrollIntoViewIfNeeded()
  await captureNextToReference(page, '49-plan-optimise')
  await page.getByRole('button', { name: 'C’est parti !' }).scrollIntoViewIfNeeded()
  await captureNextToReference(page, '50-plan-complet')

  await cooks(page).getByRole('button', { name: 'Léa' }).click()
  await expect(bubbleSaying(page, 'Seul')).toBeVisible()
  await captureNextToReference(page, '51-plan-seul')
  await cooks(page).getByRole('button', { name: 'Léa' }).click()
  await expect(bubbleSaying(page, 'à deux')).toBeVisible()
  await captureNextToReference(page, '52-plan-deux')

  // Le décompte se fige à « 2 » : l'horloge de la page ne tourne plus que quand le scénario la fait tourner.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000)
  await page.getByRole('button', { name: 'C’est parti !' }).click()
  await expect(bubbleSaying(page, '3')).toBeVisible()
  await page.clock.runFor(850)
  await expect(bubbleSaying(page, '2')).toBeVisible()
  await captureNextToReference(page, '53-plan-compte')
  expect(unexpected).toEqual([])
})

test('la cuisine : la carte, « Fait », la voix, le minuteur qui sonne, puis « C’est cuit ! »', async ({ page }) => {
  phoneOnly()
  const unexpected: string[] = []
  const api = inKitchen()
  // Le temps passe d'un coup dans le navigateur, et du même coup pour la fausse API.
  let skipped = 0
  const pass = async (duration: string, milliseconds: number) => {
    skipped += milliseconds
    await page.clock.fastForward(duration)
  }
  const cooking = kitchen(
    sessionId(1),
    { [COOK.sam]: [STEPS.onions, STEPS.bake, STEPS.parmesan] },
    { now: () => Date.now() + skipped, api },
  )
  const speaking = http.get(`${API}/me/preferences`, () => fresh({ person: { speak_replies: true }, device: { hands_free: false } }))
  // « C’est cuit ! » relit le dressage, pour suivre un rangement fait par l’autre ; la cuisine garde ses réponses, placées avant.
  const end = dressingAndStoring(api, sessionId(1))
  await connect(page, SAM, [speaking, ...api.handlers, ...cooking.handlers, ...end.handlers], unexpected)
  const voice = await deviceSpeech(page)
  await page.clock.install()
  await page.goto(kitchenOf(sessionId(1)))
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()
  await captureNextToReference(page, '55-cuisine')

  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(cardSaying(page, STEPS.bake.text)).toBeVisible()
  await captureNextToReference(page, '56-cuisine-fait')
  await voice.press('C’est fait')
  await captureNextToReference(page, '57-cuisine-voix')
  await voice.release()
  await expect(cardSaying(page, STEPS.parmesan.text)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Pendant ce temps' })).toContainText(OVEN_TIMER)
  await captureNextToReference(page, '58-cuisine-minuteur')

  await voice.press('Il reste combien de temps ?')
  await captureNextToReference(page, '59-cuisine-question')
  await voice.release()
  await expect.poll(async () => (await voice.said()).at(-1)).toMatch(/^Encore 3[45]\smin pour le four\.$/)
  await captureNextToReference(page, '60-cuisine-reponse')

  await pass('34:50', (34 * 60 + 50) * 1_000)
  await captureNextToReference(page, '61-cuisine-avance')
  await pass('00:15', 15_000)
  await expect(alarm(page)).toBeVisible()
  await captureNextToReference(page, '62-cuisine-dring')
  await alarm(page)
    .getByRole('button', { name: `Sorti, ${OVEN_TIMER}` })
    .click()
  await expect(alarm(page)).toBeHidden()
  await captureNextToReference(page, '63-cuisine-suite')

  await page.getByRole('button', { name: 'Fait', exact: true }).click()
  await expect(page).toHaveURL(storingOf(sessionId(1)))
  await expect(page.getByRole('heading', { name: 'C’est cuit !' })).toBeVisible()
  await captureNextToReference(page, '64-cuisine-cuit')
  expect(unexpected).toEqual([])
})

test('l’imprévu : Léa s’en va, le plan refait, « Un souci », puis la pause', async ({ page }) => {
  phoneOnly()
  const unexpected: string[] = []
  const api = inKitchen()
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.onions, STEPS.spices], [COOK.lea]: [STEPS.assemble, STEPS.parmesan] })
  await connect(page, SAM, [...api.handlers, ...cooking.handlers, ...plan(api, sessionId(1)).handlers], unexpected)
  await page.goto(kitchenOf(sessionId(1)))
  await expect(cardSaying(page, STEPS.onions.text)).toBeVisible()

  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  const actions = page.getByRole('dialog', { name: 'En cuisine' })
  await expect(actions.getByRole('button', { name: 'Léa s’en va' })).toBeVisible()
  await captureNextToReference(page, '65-imprevu')
  await actions.getByRole('button', { name: 'Léa s’en va' }).click()
  await expect(bubbleSaying(page, 'Léa s’en va ?')).toBeVisible()
  await captureNextToReference(page, '66-imprevu-bulle')
  await page.reload()
  await expect(page.getByText('Fin vers 12 h 10', { exact: true })).toBeVisible()
  await captureNextToReference(page, '67-imprevu-plan')

  await page.getByRole('button', { name: 'Un souci' }).click()
  const trouble = page.getByRole('dialog', { name: 'Un souci' })
  await expect(trouble.getByRole('button', { name: 'C’est raté' })).toBeVisible()
  await captureNextToReference(page, '68-imprevu-souci')
  await page.keyboard.press('Escape')
  await expect(trouble).toBeHidden()

  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  await actions.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByRole('button', { name: 'Reprendre' })).toBeVisible()
  await captureNextToReference(page, '69-imprevu-pause')
  expect(unexpected).toEqual([])
})

test('le rangement : dresser, peser, les places, « Tout ranger », puis la session et son pouce', async ({ page }) => {
  phoneOnly()
  const unexpected: string[] = []
  const api = toStore()
  const end = dressingAndStoring(api, sessionId(1))
  const thumbs = http.post(`${API}/cooking-sessions/${sessionId(1)}/thumbs`, async ({ request }) => {
    const { recipe_id } = (await request.json()) as { recipe_id: string }
    return fresh({ recipe_id, preference: 'like' })
  })
  await connect(page, SAM, [...api.handlers, ...end.handlers, thumbs], unexpected)
  await page.goto(storingOf(sessionId(1)))
  const lasagna = dressingCard(page, 1)
  await expect(lasagna.getByRole('paragraph').first()).toContainText('estimé')
  await captureNextToReference(page, '70-ranger')
  await lasagna.getByRole('button', { name: 'Peser le plat' }).click()
  await lasagna.getByRole('textbox', { name: 'cuit, sans son récipient' }).fill('1180')
  await lasagna.getByRole('button', { name: 'C’est pesé' }).click()
  await expect(bubbleSaying(page, 'Pesé !')).toBeVisible()
  await captureNextToReference(page, '71-ranger-pese')

  const places = page.getByText('4 au frigo, 6 au congélateur.')
  await places.scrollIntoViewIfNeeded()
  await captureNextToReference(page, '72-ranger-cuisson')
  await page.getByRole('button', { name: `${titleOf(1)} pour Léa, 1 sur 2 : mettre au frigo` }).click()
  await expect(page.getByText('5 au frigo, 5 au congélateur.')).toBeVisible()
  // « Tout ranger » attend que la proposition relue porte le jeton déplacé.
  await expect(page.getByRole('button', { name: 'Tout ranger' })).not.toHaveAttribute('aria-busy')
  await captureNextToReference(page, '73-ranger-glisse')
  await page.getByRole('button', { name: 'Tout ranger' }).scrollIntoViewIfNeeded()
  await captureNextToReference(page, '74-ranger-cinq')

  await page.getByRole('button', { name: 'Tout ranger' }).click()
  await expect(page.getByText('10 parts rangées !')).toBeVisible()
  await captureNextToReference(page, '75-ranger-range')
  const sessionEnd = page.getByRole('region', { name: 'La session' })
  await sessionEnd.scrollIntoViewIfNeeded()
  await captureNextToReference(page, '76-ranger-session')
  await sessionEnd.getByRole('button', { name: `${titleOf(1)} : on aime` }).click()
  await expect(sessionEnd.getByRole('button', { name: `${titleOf(1)} : on aime` })).toHaveAttribute('aria-pressed', 'true')
  await captureNextToReference(page, '77-ranger-pouce')
  expect(unexpected).toEqual([])
})

test.describe('au PC', () => {
  test.use({ viewport: { width: 1500, height: 940 } })

  test('le plan à deux, la frise à côté du menu', async ({ page }) => {
    test.skip(test.info().project.name !== 'pc', 'la référence du PC est en 1500 × 940')
    const unexpected: string[] = []
    const api = household([session(1, { state: 'ready', recipes: EXAMPLE })])
    await connect(page, SAM, [...api.handlers, ...plan(api, sessionId(1)).handlers], unexpected)
    await page.goto(planOf(sessionId(1)))
    await page.getByRole('button', { name: 'Préparer le plan' }).click()
    await expect(bubbleSaying(page, 'à deux')).toBeVisible()
    await captureNextToReference(page, '78-pc')
    expect(unexpected).toEqual([])
  })
})
