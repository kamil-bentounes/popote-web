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
// Une balance de cuisine pèse au gramme, au mieux au dixième : le centième ne se pèse pas.
const WEIGHED_TO_THE_TENTH = new Set(['mg', 'g', 'ml'])
const QUARTER = 1 / 4
// Une recette pour 6 ramenée à 1 part donne des sixièmes : sous le quart, on compte encore en fractions jusqu'au huitième, et
// sous la moitié d'un huitième, plus rien de mesurable ne s'en approche.
const SMALL_STEPS: readonly (readonly [number, string])[] = [
  [1 / 8, '⅛'],
  [1 / 6, '⅙'],
  [1 / 5, '⅕'],
  [QUARTER, '¼'],
]
const SMALLEST = 1 / 16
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
 * « ⅙ », « ¾ », « 2 ⅓ », « 3 » : une quantité de cuisine à la fraction la plus proche — on ne mesure pas 1,27 cuillère — et la
 * valeur écrite ; `null` sous le seizième, que toute fraction trahirait.
 */
function asFraction(quantity: number): readonly [string, number] | null {
  if (quantity < SMALLEST) return null
  const units = Math.floor(quantity)
  const distance = (value: number) => Math.abs(quantity - units - value)
  const steps = quantity < QUARTER ? SMALL_STEPS : STEPS
  const [value, fraction] = steps.reduce((best, step) => (distance(step[0]) < distance(best[0]) ? step : best))
  if (fraction === null) return [whole.format(units + value), units + value]
  return [units === 0 ? fraction : `${units}${NBSP}${fraction}`, units + value]
}

// L'API écrit l'unité au singulier (« pincée », « c. à soupe ») ; l'écran l'accorde au nombre écrit, pluriel dès deux en
// français. Le premier mot porte la marque (« cuillères à soupe ») ; une abréviation (« g », « c. », « u ») et un mot en
// -s, -x ou -z n'en prennent pas.
const plural = new Intl.PluralRules('fr')
const IRREGULAR_PLURALS: Readonly<Record<string, string>> = { bocal: 'bocaux' }

function agreedUnit(unit: string, written: number): string {
  if (plural.select(written) === 'one' || MEASURED.has(unit)) return unit
  const [first = '', ...rest] = unit.split(' ')
  if (first.length < 2 || /[.sxz]$/.test(first)) return unit
  return [IRREGULAR_PLURALS[first] ?? `${first}s`, ...rest].join(' ')
}

/** « boîtes », « bocaux » : l'unité d'un compte, au pluriel. */
export const unitPlural = (unit: string): string => agreedUnit(unit, 2)

/**
 * « 800 g », « 12,5 cl », « ¾ c. à soupe », « 3 » (des pièces : l'API ne donne pas d'unité). L'API rend la quantité à l'échelle au
 * centième ; l'écran garde ce qui se mesure en cuisine : pour ce qui se pèse ou se verse, le gramme près au-delà de 100, le
 * dixième au-delà de 10 (et des grammes sous 10) ; pour une cuillère ou une pièce, à toute taille, la fraction la plus proche
 * plutôt que « 0,75 » ou « 16,7 ».
 */
export function formatQuantity(quantity: number, unit: string | null): string {
  const fraction = unit === null || !MEASURED.has(unit) ? asFraction(quantity) : null
  const weighed = unit !== null && WEIGHED_TO_THE_TENTH.has(unit)
  const [number, decimals] = quantity >= 100 ? [whole, 0] : quantity >= 10 || weighed ? [tenths, 1] : [hundredths, 2]
  const [written, value] = fraction ?? [number.format(quantity), Number(quantity.toFixed(decimals))]
  return unit === null ? written : `${written}${NBSP}${agreedUnit(unit, value)}`
}

// L'unité du dessus et combien elle en vaut.
const LARGER_UNITS: Readonly<Record<string, readonly [number, string]>> = {
  g: [1000, 'kg'],
  ml: [1000, 'l'],
  cl: [100, 'l'],
  dl: [10, 'l'],
}

/**
 * La quantité d'une ligne de recette : passé le kilo ou le litre (une recette portée à 20 parts), l'unité du dessus, « 1,2 kg »
 * plutôt que « 1 200 g » et « 1 l » plutôt que « 100 cl ». Une quantité qui s'écrirait « 1 000 g » une fois arrondie passe aussi.
 */
export function formatLineQuantity(quantity: number, unit: string | null): string {
  const larger = unit === null ? undefined : LARGER_UNITS[unit]
  if (larger === undefined || Math.round(quantity) < larger[0]) return formatQuantity(quantity, unit)
  const [factor, largerUnit] = larger
  return formatQuantity(quantity / factor, largerUnit)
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
