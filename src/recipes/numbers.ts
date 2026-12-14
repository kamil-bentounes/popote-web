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

/** « 1,5 » comme « 1.5 » ; un champ vide ou qui n'est pas un nombre ne l'est pas. */
export function parseNumber(text: string): number {
  const trimmed = text.trim()
  return trimmed === '' ? Number.NaN : Number(trimmed.replace(',', '.'))
}

export const fits = (value: number, bounds: NumberBounds) =>
  Number.isFinite(value) &&
  (bounds.lowExcluded ? value > bounds.low : value >= bounds.low) &&
  value <= bounds.high &&
  (!bounds.whole || Number.isInteger(value))
