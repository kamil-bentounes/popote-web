import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Un texte posé sans fond ne croise pas le trait du sol (`.sol`) : il est tout au-dessus du sol, ou tout en dessous de son trait.
 * Le bord haut du sol s'arrondit en ellipse (`border-radius` du coin), et descend vers ses côtés : sous les deux bords du texte,
 * le trait est plus bas qu'en son milieu.
 */
export async function expectClearOfTheGround(page: Page, text: Locator) {
  const ground = await page.locator('.sol').evaluate((sol) => {
    const box = sol.getBoundingClientRect()
    const style = getComputedStyle(sol)
    const [across = '0', down = across] = style.borderTopLeftRadius.split(' ')
    const length = (value: string, whole: number) => (value.endsWith('%') ? (whole * parseFloat(value)) / 100 : parseFloat(value))
    return { left: box.left, right: box.right, top: box.top, rx: length(across, box.width), ry: length(down, box.height), stroke: parseFloat(style.borderTopWidth) }
  })
  const strokeBottomAt = (x: number) => {
    const fromCorner = Math.min(Math.max(0, ground.left + ground.rx - x, x - (ground.right - ground.rx)), ground.rx)
    return ground.top + ground.ry - ground.ry * Math.sqrt(1 - (fromCorner / ground.rx) ** 2) + ground.stroke
  }
  const box = await text.boundingBox()
  if (box === null) throw new Error('texte invisible')
  const above = box.y + box.height <= ground.top
  const below = box.y >= Math.max(strokeBottomAt(box.x), strokeBottomAt(box.x + box.width))
  expect(above || below, `le trait du sol (en haut à ${ground.top} px) barre le texte (de ${box.y} à ${box.y + box.height} px)`).toBe(true)
}
