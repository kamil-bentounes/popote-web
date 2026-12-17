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

// Ce qui se pèse ou se verse au verre doseur garde ses décimales ; une cuillère, une pincée ou une pièce se compte en fractions.
const MEASURED = new Set(['mg', 'g', 'kg', 'ml', 'cl', 'dl', 'l'])
const QUARTER = 1 / 4
// Ce qui suit l'unité entière : rien, une fraction, ou l'unité suivante.
const STEPS: readonly (readonly [number, string | null])[] = [
  [0, null],
  [QUARTER, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
  [1, null],
]

/**
 * « ¾ », « 2 ⅓ », « 3 » : une quantité de cuisine à la fraction la plus proche — on ne mesure pas 1,27 cuillère ; `null` sous le
 * quart, que l'arrondi trahirait.
 */
function asFraction(quantity: number): string | null {
  if (quantity < QUARTER) return null
  const units = Math.floor(quantity)
  const distance = (value: number) => Math.abs(quantity - units - value)
  const [value, fraction] = STEPS.reduce((best, step) => (distance(step[0]) < distance(best[0]) ? step : best))
  if (fraction === null) return whole.format(units + value)
  return units === 0 ? fraction : `${units}${NBSP}${fraction}`
}

/**
 * « 800 g », « 12,5 cl », « ¾ c. à soupe », « 3 » (des pièces : l'API ne donne pas d'unité). L'API rend la quantité à l'échelle au
 * centième ; l'écran garde ce qui se mesure en cuisine : le gramme près au-delà de 100, le dixième au-delà de 10, et sous 10 la
 * fraction de cuillère ou de pièce la plus proche plutôt que « 0,75 » ou « 1,27 ».
 */
export function formatQuantity(quantity: number, unit: string | null): string {
  const fraction = quantity < 10 && (unit === null || !MEASURED.has(unit)) ? asFraction(quantity) : null
  const written = fraction ?? (quantity >= 100 ? whole : quantity >= 10 ? tenths : hundredths).format(quantity)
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
