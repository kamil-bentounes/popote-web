import { test, expect } from './garde.ts'
import { ouvreLeBanc } from './banc.ts'
import { installClock } from './horloge.ts'

test('après une navigation, une animation datée sur l’horloge simulée (comme Motion le fait) part tout de suite', async ({ page }) => {
  await installClock(page, new Date('2026-11-18T11:00:00Z'))
  await ouvreLeBanc(page)
  await page.clock.runFor(5000)
  await ouvreLeBanc(page)

  const started = await page.evaluate(() => {
    const animation = document.body.animate([{ opacity: 0.5 }, { opacity: 1 }], 1000)
    animation.startTime = performance.now()
    return animation.currentTime
  })
  expect(Number(started)).toBeGreaterThanOrEqual(0)
  expect(Number(started)).toBeLessThan(1000)
})
