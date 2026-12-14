import type { Page } from '@playwright/test'
import { expect } from '../garde.ts'

// La limite de Popote quand elle est disponible (`GET /assistant/limite`).
export const AVAILABLE_LIMIT = {
  available: true,
  mode: 'normal',
  cause: null,
  back_at: null,
  remaining_day_pct: 80,
  remaining_month_pct: 90,
  day_back_at: null,
  month_back_at: null,
  warn_below_pct: 20,
}

/**
 * Sur PC, la colonne de Popote (spec § 9) lit, sur chaque écran connecté, le fil du jour et la limite ; le mode vocal, à son
 * ouverture, lit aussi les préférences. Un essai qui ne parle pas à Popote les sert ainsi, par chemin : aucun fil, Popote disponible,
 * aucune réponse lue à voix haute. Sans eux, la `404` de l'API simulée serait une erreur de console.
 */
export const QUIET_POPOTE: Readonly<Record<string, object>> = {
  '/api/v1/threads': { items: [], next_cursor: null },
  '/api/v1/assistant/limite': AVAILABLE_LIMIT,
  '/api/v1/me/preferences': { person: { speak_replies: false }, device: { hands_free: false } },
}

/** Popote sur PC : sa colonne, à droite de chaque écran connecté (spec § 9). */
export const popoteColumn = (page: Page) => page.getByRole('region', { name: 'Popote', exact: true })

/** Popote : sa feuille sur un téléphone, ouverte par la barre au besoin ; sa colonne sur PC (spec § 9). */
export async function openPopote(page: Page, isMobile: boolean) {
  if (!isMobile) return popoteColumn(page)
  const sheet = page.getByRole('dialog', { name: 'Dis-moi' })
  if (!(await sheet.isVisible())) await page.getByRole('button', { name: 'Parle-moi, ou écris' }).click()
  await expect(sheet).toBeVisible()
  return sheet
}

/** La boîte ne passe-t-elle pas sous Popote ? Sur un téléphone, au-dessus de la barre « Parle-moi » ; sur PC, à gauche de sa colonne. */
export async function isClearOfPopote(page: Page, box: { x: number; y: number; width: number; height: number }): Promise<boolean> {
  const column = popoteColumn(page)
  if (await column.isVisible()) return box.x + box.width <= (await column.boundingBox())!.x
  const bar = (await page.getByRole('button', { name: 'Parle-moi, ou écris' }).locator('..').boundingBox())!
  return box.y + box.height <= bar.y
}
