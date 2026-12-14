import type { Page } from '@playwright/test'
import { connect, household, retained, SAM, session, sessionId } from './aides/cuisiner.ts'
import { COOK, kitchen, network, STEPS } from './aides/plan-et-cuisine.ts'
import { expect, test } from './garde.ts'

// Le critère 18 du monde Cuisiner (spec § 20) quand la page se recharge sans réseau : seul le service worker la rouvre. Il se joue dans
// Chromium seul, comme `pwa.spec.ts` ; les minuteurs sans réseau se jouent sur tous les navigateurs, dans `cuisiner.scenarios.spec.ts`.
test.skip(({ browserName }) => browserName !== 'chromium', 'service worker : Chromium seul')

const KITCHEN = `/cuisiner/session/${sessionId(1)}/cuisine`
const card = (page: Page, text: string) => page.getByRole('heading', { level: 2, name: text })
const done = (page: Page) => page.getByRole('button', { name: 'Fait', exact: true })
/**
 * L'heure d'un appui se sait à quelques millisecondes : l'API date son jeton quand elle envoie la lecture, l'appareil compte le temps
 * écoulé depuis qu'il l'a reçue, et la page rechargée refait ce compte d'une horloge à l'autre, à la milliseconde.
 */
const PRESS_SLACK_MS = 50

test('18. sans réseau, « Fait » donne la carte suivante de la liste d’avance ; rechargée, la page garde la carte et les « Fait » en attente, qui partent au retour du réseau à l’heure de l’appui', async ({
  page,
  context,
}) => {
  const unexpected: string[] = []
  const api = household([session(1, { state: 'cooking', recipes: [retained(1, 6), retained(2, 4)] })])
  const cooking = kitchen(sessionId(1), { [COOK.sam]: [STEPS.onions, STEPS.spices], [COOK.lea]: [STEPS.assemble] })
  // Au niveau du navigateur : la fausse API répond aussi aux appels du service worker.
  await connect(context, SAM, [...api.handlers, ...cooking.handlers], unexpected)
  const line = await network(context)
  await page.goto(KITCHEN)
  await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state)
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  await expect(card(page, STEPS.onions.text)).toBeVisible()

  await line.cut()
  await expect(page.getByText('Garde Popote ouverte : je ne pourrai pas te prévenir autrement.')).toBeVisible()
  const firstPressed = Date.now()
  await done(page).click()
  await expect(card(page, STEPS.spices.text)).toBeVisible()
  await expect(page.getByText('En attente.')).toBeVisible()

  await page.reload()
  await expect(card(page, STEPS.spices.text)).toBeVisible()
  await expect(page.getByText('En attente.')).toBeVisible()
  // Rouverte sans réseau, la page ne garde aucun prénom (§ 19) : Léa est « L’autre cuisinier », sur une ligne ou sur sa carte.
  await expect(page.getByText('L’autre cuisinier').first()).toBeVisible()
  await expect(page.getByText('Léa')).toHaveCount(0)
  const secondPressed = Date.now()
  await done(page).click()
  await expect(page.getByRole('paragraph').filter({ hasText: 'Pas d’autre carte sans réseau.' })).toHaveText(
    'Pas d’autre carte sans réseau. Garde l’écran allumé.',
  )
  expect(cooking.received).toEqual([])

  const restored = Date.now()
  await line.restore()
  await expect(page.getByText('En attente.')).toHaveCount(0)
  await expect(page.getByRole('strong').filter({ hasText: 'Rien pour toi pour l’instant.' })).toBeVisible()
  expect(cooking.received).toEqual([
    expect.objectContaining({ kind: 'done', target: STEPS.onions.id }),
    expect.objectContaining({ kind: 'done', target: STEPS.spices.id }),
  ])
  const [first, second] = cooking.received
  // Chaque « Fait » dit l'heure de son appui, pas celle de son arrivée.
  expect(first!.pressedAt).toBeGreaterThanOrEqual(firstPressed - PRESS_SLACK_MS)
  expect(first!.pressedAt).toBeLessThan(secondPressed)
  expect(second!.pressedAt).toBeGreaterThanOrEqual(secondPressed - PRESS_SLACK_MS)
  expect(second!.pressedAt).toBeLessThan(restored)
  expect(first!.receivedAt).toBeGreaterThanOrEqual(restored)
  expect(unexpected).toEqual([])
})
