// La seule façon d'écrire une durée ou une énergie dans le monde Cuisiner (plan, règles communes) : l'API les calcule, l'écran les
// écrit. L'unité suit une espace insécable (spec, § 19), pour ne jamais passer seule à la ligne.
const NBSP = '\u00a0'
const kcal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })

/** « 15 min », « 1 h », « 1 h 05 » : une durée rendue en minutes. */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) throw new RangeError(`Durée en minutes invalide : ${minutes}`)
  const total = Math.round(minutes)
  const hours = Math.floor(total / 60)
  const rest = total % 60
  if (hours === 0) return `${rest}${NBSP}min`
  return rest === 0 ? `${hours}${NBSP}h` : `${hours}${NBSP}h${NBSP}${String(rest).padStart(2, '0')}`
}

/** « 480 kcal », « 1 480 kcal » : l'énergie d'une part, à la calorie près. */
export const formatKcal = (value: number): string => `${kcal.format(value)}${NBSP}kcal`
