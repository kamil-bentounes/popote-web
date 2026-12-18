/** Les bornes d'un nombre tapé, comme l'API les pose ; `low` est exclu quand l'API l'exclut (un poids, une quantité). */
export interface NumberBounds {
  low: number
  lowExcluded: boolean
  high: number
  whole: boolean
}

export const SERVINGS: NumberBounds = { low: 1, lowExcluded: false, high: 20, whole: true }
/** De 1 minute à 48 heures. */
export const MINUTES: NumberBounds = { low: 1, lowExcluded: false, high: 2880, whole: true }
export const QUANTITY: NumberBounds = { low: 0, lowExcluded: true, high: 100_000, whole: false }

// « 1/2 », « 1 1/2 » : une fraction comme une recette l'écrit, sur des entiers.
const FRACTION = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/
// Des chiffres, et une virgule ou un point : `Number` lirait aussi « 1e3 », « 0x10 » ou « Infinity ».
const DECIMAL = /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/

/** « 1,5 » comme « 1.5 », « 1/2 » comme « 0,5 » ; un champ vide ou qui n'est pas un nombre ne l'est pas. */
export function parseNumber(text: string): number {
  const trimmed = text.trim()
  if (DECIMAL.test(trimmed)) return Number(trimmed.replace(',', '.'))
  const fraction = FRACTION.exec(trimmed)
  if (fraction === null) return Number.NaN
  const [, whole = '0', numerator, denominator] = fraction
  return Number(whole) + Number(numerator) / Number(denominator)
}

export const fits = (value: number, bounds: NumberBounds) =>
  Number.isFinite(value) &&
  (bounds.lowExcluded ? value > bounds.low : value >= bounds.low) &&
  value <= bounds.high &&
  (!bounds.whole || Number.isInteger(value))
