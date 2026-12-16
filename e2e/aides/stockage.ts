import type { Page } from '@playwright/test'

/**
 * Ce que la page garde dans son stockage local et de session, hors la seule exception d'un parcours : le drapeau qui dit qu'une session a
 * été vue ouverte sur l'appareil (`src/etats/session-vue.ts`), l'ombre lisible du cookie de session, rien de la personne. Il ne compte
 * que sous son nom et avec sa valeur : autre chose écrit sous ce nom est compté.
 */
export function stockageDeLaPage(page: Page): Promise<{ local: number; session: number }> {
  return page.evaluate(
    (drapeau) => ({
      local: Object.keys(localStorage).filter((cle) => !(cle === drapeau && localStorage.getItem(cle) === '1')).length,
      session: sessionStorage.length,
    }),
    'popote:session-vue',
  )
}
