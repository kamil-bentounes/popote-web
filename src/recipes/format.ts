import type { Amount } from '../api/ressources/recipes'

// La seule façon d'écrire une durée, une quantité ou une valeur dans le monde Cuisiner (plan, règles communes) : l'API les
// calcule, l'écran les écrit. L'unité suit une espace insécable (spec, § 19), pour ne jamais passer seule à la ligne.
const NBSP = '\u00a0'
const upTo = (digits: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits })
const whole = upTo(0)
const tenths = upTo(1)
const hundredths = upTo(2)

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
export const formatKcal = (value: number): string => `${whole.format(value)}${NBSP}kcal`

/**
 * « 800 g », « 12,5 cl », « 0,25 pincée », « 3 » (des pièces : l'API ne donne pas d'unité). L'API rend la quantité à l'échelle au
 * centième ; l'écran garde ce qui se mesure en cuisine : le gramme près au-delà de 100, le dixième au-delà de 10.
 */
export function formatQuantity(quantity: number, unit: string | null): string {
  const written = (quantity >= 100 ? whole : quantity >= 10 ? tenths : hundredths).format(quantity)
  return unit === null ? written : `${written}${NBSP}${unit}`
}

/**
 * « 480 kcal », « 36 g » ; « 480 à 540 kcal » quand l'estimation a une fourchette (un poids tiré d'une pièce, spec § 4.4) : on
 * écrit alors ses bornes, pas la valeur du milieu. Les grammes au dixième, l'énergie à l'unité.
 */
export function formatAmount({ value, low, high }: Amount, unit: 'kcal' | 'g'): string {
  const number = unit === 'kcal' ? whole : tenths
  const [from, to] = [number.format(low), number.format(high)]
  return `${from === to ? number.format(value) : `${from}${NBSP}à${NBSP}${to}`}${NBSP}${unit}`
}
