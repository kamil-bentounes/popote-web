import type { EditableFood, FoodChange } from '../../api/ressources/foods'

export interface ProductDraft {
  name: string
  kcal: string
  protein: string
  unit: string
  weight: string
}

export type DraftField = keyof ProductDraft

// Les bornes de l'API (`FoodChange`) : le champ les dit avant l'envoi plutôt qu'un `422` après.
const NAME_MAX = 80
const UNIT_MAX = 20
const KCAL_MAX = 900
const PROTEIN_MAX = 100
const WEIGHT_MIN = 1
const WEIGHT_MAX = 5000
const GRAM = 'g'

// Le français écrit la virgule ; le point, collé d'ailleurs, est lu aussi.
const DECIMAL = /^\d+(?:[.,]\d+)?$/

const written = (value: number) => String(value).replace('.', ',')

function numberBetween(text: string, min: number, max: number): number | undefined {
  const trimmed = text.trim()
  if (!DECIMAL.test(trimmed)) return undefined
  const value = Number(trimmed.replace(',', '.'))
  return value >= min && value <= max ? value : undefined
}

// En caractères, comme l'API les compte, non en unités UTF-16.
const lengthBetween = (text: string, max: number) => {
  const length = [...text].length
  return length >= 1 && length <= max
}

/** « g », sans casse, se compte au gramme : il pèse 1 g, et la feuille ne demande pas de poids. */
export const isGram = (unit: string) => unit.trim().toLowerCase() === GRAM

export const draftOf = (food: EditableFood): ProductDraft => ({
  name: food.name,
  kcal: written(food.per_100g.kcal),
  protein: written(food.per_100g.protein_g),
  unit: food.unit,
  weight: written(food.unit_g),
})

export type DraftReading = { change: FoodChange; invalid?: undefined } | { change?: undefined; invalid: ReadonlySet<DraftField> }

/** La correction que dit la feuille : seulement ce qui a changé (merge patch), l'unité toujours avec son poids ; ou les champs hors bornes. */
export function readDraft(draft: ProductDraft, food: EditableFood): DraftReading {
  const invalid = new Set<DraftField>()
  const name = draft.name.trim()
  if (!lengthBetween(name, NAME_MAX)) invalid.add('name')
  const kcal = numberBetween(draft.kcal, 0, KCAL_MAX)
  if (kcal === undefined) invalid.add('kcal')
  const protein = numberBetween(draft.protein, 0, PROTEIN_MAX)
  if (protein === undefined) invalid.add('protein')
  const unit = isGram(draft.unit) ? GRAM : draft.unit.trim()
  if (!lengthBetween(unit, UNIT_MAX)) invalid.add('unit')
  const unitWeight = unit === GRAM ? 1 : numberBetween(draft.weight, WEIGHT_MIN, WEIGHT_MAX)
  if (unitWeight === undefined) invalid.add('weight')
  if (invalid.size > 0 || kcal === undefined || protein === undefined || unitWeight === undefined) return { invalid }

  const change: FoodChange = {}
  if (name !== food.name) change.name = name
  if (kcal !== food.per_100g.kcal) change.kcal = kcal
  if (protein !== food.per_100g.protein_g) change.protein_g = protein
  if (unit !== food.unit || unitWeight !== food.unit_g) {
    change.unit = unit
    change.unit_g = unitWeight
  }
  return { change }
}
