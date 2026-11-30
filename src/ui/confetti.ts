/*
 * Les trajectoires des confettis, en fonctions pures : la graine décide de tout (jamais `Math.random`), donc un test les rejoue
 * à l'identique et le banc les compare. Les bornes sont celles du script de démonstration de `reference.html` : un éventail vers le
 * haut, de 90 à 240 px, puis une retombée de 220 px, en 1,4 à 2 s, avec jusqu'à une rotation et quart de chaque côté.
 */

/** Les cinq couleurs franches des confettis (tomate, jaune, menthe, ciel, rose), posées par `.confetti--0` à `.confetti--4`. */
export const COULEURS_CONFETTI = 5

/** Au-delà, un jet pèserait plus qu'il ne fête : 60 particules animées d'un coup sont déjà beaucoup pour un téléphone. */
export const NOMBRE_MAX = 60

export interface Trajectoire {
  /** Le rang de la couleur, de 0 à 4. */
  couleur: number
  /** Où la particule finit, en px depuis l'origine du jet (vers la droite). */
  dx: number
  /** Idem vers le bas : l'éventail monte, la retombée ajoute 220 px. */
  dy: number
  /** Combien elle a tourné à la fin, en degrés. */
  rotation: number
  /** Combien de temps elle vole, en secondes. */
  duree: number
}

const RETOMBEE_PX = 220
const OUVERTURE_RAD = 2.2 // l'éventail s'ouvre de ± 1,1 rad autour de la verticale

/** mulberry32 : un générateur de 32 bits minuscule, déterministe, de qualité largement suffisante pour des confettis. */
function mulberry32(graine: number): () => number {
  let etat = graine >>> 0
  return () => {
    etat = (etat + 0x6d2b79f5) >>> 0
    let t = etat
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** `n` trajectoires (60 au plus) pour une graine donnée. */
export function trajectoires(graine: number, n: number): Trajectoire[] {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`nombre de confettis invalide : ${n}`)
  const hasard = mulberry32(graine)
  return Array.from({ length: Math.min(n, NOMBRE_MAX) }, (_, rang) => {
    const angle = -Math.PI / 2 + (hasard() - 0.5) * OUVERTURE_RAD
    const distance = 90 + hasard() * 150
    return {
      couleur: rang % COULEURS_CONFETTI,
      dx: Math.cos(angle) * distance,
      dy: Math.sin(angle) * distance + RETOMBEE_PX,
      rotation: (hasard() - 0.5) * 900,
      duree: 1.4 + hasard() * 0.6,
    }
  })
}

/** Une graine de 32 bits tirée par le navigateur : le seul endroit où le hasard entre, en dehors de tout rendu. */
export function graineAleatoire(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!
}
