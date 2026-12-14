import type { Page } from '@playwright/test'

/*
 * Les contrôles de mouvement ne mesurent pas le temps du navigateur : sous charge, WebKit saute des images et un relevé « image par image » en voit
 * trois au lieu de trente. La page tourne donc sur l'horloge simulée de Playwright (minuteurs, `requestAnimationFrame`, `performance.now`, que Motion
 * lit) : arrêtée, elle n'avance que de ce que le test lui donne, une image toutes les 16 ms, quelle que soit la charge de la machine.
 */

/** La durée d'une image de la page, en ms (60 images par seconde). */
const IMAGE = 16

/** Le temps accordé à un test qui fait avancer la page image par image : il se compte en allers-retours vers le navigateur, que la charge de la machine ralentit. */
export const TEMPS_PAR_TEST = 90_000

/** À poser avant `page.goto` : l'horloge simulée coule d'abord à la vitesse réelle, le temps de charger la page. */
export async function installeLHorloge(page: Page): Promise<void> {
  await page.clock.install()
}

/**
 * L'horloge simulée, qui coule à la vitesse réelle depuis `time`, pour les parcours qui naviguent : Playwright la garde d'un document à l'autre,
 * si bien qu'après un `page.goto` son `performance.now()` a l'âge de l'horloge quand la ligne de temps réelle, celle où le navigateur joue les
 * animations, repart de zéro. Motion date ses animations sur la première : chacune attendrait l'âge de l'horloge avant de partir (une feuille
 * restait des secondes hors de l'écran, et le test dépassait son temps). Le départ qu'on donne à une animation est donc ramené sur la ligne réelle.
 */
export async function installClock(page: Page, time: Date): Promise<void> {
  await page.clock.install({ time })
  await page.addInitScript(() => {
    const startTime = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime')!
    const ahead = () => performance.now() - Number(document.timeline.currentTime)
    Object.defineProperty(Animation.prototype, 'startTime', {
      ...startTime,
      get(this: Animation) {
        const real = startTime.get!.call(this)
        return real === null ? null : Number(real) + ahead()
      },
      set(this: Animation, simulated: CSSNumberish | null) {
        startTime.set!.call(this, simulated === null ? null : Number(simulated) - ahead())
      },
    })
  })
}

/**
 * Arrête le temps de la page : rien ne bouge plus tant que `avance` n'est pas appelé.
 *
 * Les animations du navigateur (l'API d'animations, où Motion joue les mouvements de la feuille et des cases) ne suivent pas l'horloge simulée, mais la
 * réelle : Motion leur donne un départ lu sur la simulée, que la ligne de temps réelle n'atteint que bien plus tard ou a dépassé depuis longtemps. Les
 * animations sont donc mises en pause, et replacées à chaque image selon ce départ et l'heure simulée, comme le navigateur le ferait de l'heure réelle.
 */
export async function figeLHorloge(page: Page): Promise<void> {
  await page.evaluate(() => {
    const prototype = Animation.prototype
    const depart = Object.getOwnPropertyDescriptor(prototype, 'startTime')!
    const instant = Object.getOwnPropertyDescriptor(prototype, 'currentTime')!
    // Le départ de chaque animation en marche, sur l'horloge simulée.
    const departs = new Map<Animation, number>()

    function place(animation: Animation, premier: number) {
      animation.pause()
      const ms = (performance.now() - premier) * animation.playbackRate
      instant.set!.call(animation, ms)
      // Une animation en pause n'est jamais « finie » : arrivée au bout, on la termine, ce qui rend la main à Motion.
      if (ms >= Number(animation.effect?.getComputedTiming().endTime ?? Infinity)) animation.finish()
    }

    Object.defineProperty(prototype, 'startTime', {
      ...depart,
      get(this: Animation) {
        return departs.get(this) ?? null
      },
      set(this: Animation, ms: number | null) {
        if (ms === null) departs.delete(this)
        else {
          departs.set(this, ms)
          place(this, ms)
        }
      },
    })
    const anime = Element.prototype.animate
    Element.prototype.animate = function (this: Element, ...parametres: Parameters<Element['animate']>) {
      const animation = anime.apply(this, parametres)
      departs.set(animation, performance.now())
      animation.pause()
      return animation
    }
    requestAnimationFrame(function suit() {
      for (const [animation, premier] of departs) {
        if (animation.playState === 'finished' || animation.playState === 'idle') departs.delete(animation)
        else place(animation, premier)
      }
      requestAnimationFrame(suit)
    })
  })
  // `pauseAt` ne remonte jamais le temps, et l'horloge coule encore pendant l'aller-retour : le point d'arrêt est pris assez loin devant.
  const maintenant = await page.evaluate(() => Date.now())
  await page.clock.pauseAt(maintenant + 1000)
}

/**
 * Laisse passer au moins `ms` de temps de la page, minuteurs et images comprises, puis le fige de nouveau. Image par image, par appels séparés : Motion
 * garde l'heure en mémoire tant que la même pile d'appels dure (jusqu'au prochain micro-travail), et un seul `runFor` lui montrerait un temps figé.
 */
export async function avance(page: Page, ms: number): Promise<void> {
  for (let ecoule = 0; ecoule < ms; ecoule += IMAGE) await page.clock.runFor(IMAGE)
}
