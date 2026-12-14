import type { DraftEdit, DraftIngredient, DraftStep, IngredientEdit, ReadyDraft, StepEdit } from '../api/ressources/recipe-drafts'

/** Le brouillon tel que l'API le corrige : entier, car ce qui n'est plus dans la correction est retiré. */
export type FullEdit = Required<DraftEdit> & { ingredients: IngredientEdit[]; steps: StepEdit[] }

/** Une ligne rendue telle quelle garde ce que l'API en avait reconnu, et son doute. */
const ingredientEdit = ({ id, text, quantity, unit, counted, food }: DraftIngredient): IngredientEdit => ({
  id,
  text,
  quantity,
  unit,
  counted,
  food_id: food?.id ?? null,
})

/** Une durée rendue telle quelle garde son origine (« estimé »). */
const stepEdit = ({ id, text, minutes, nature, appliance_type, temperature_c }: DraftStep): StepEdit => ({
  id,
  text,
  minutes,
  nature,
  appliance_type,
  temperature_c,
})

export const asEdit = (draft: ReadyDraft): FullEdit => ({
  title: draft.title,
  servings: draft.servings,
  ingredients: draft.ingredients.map(ingredientEdit),
  steps: draft.steps.map(stepEdit),
})

/** `item` à sa place s'il y est déjà, à la fin sinon. */
export const replacing = <Item extends { id: string }>(items: readonly Item[], item: Item) =>
  items.some(({ id }) => id === item.id) ? items.map((candidate) => (candidate.id === item.id ? item : candidate)) : [...items, item]

export const without = <Item extends { id: string }>(items: readonly Item[], id: string) => items.filter((item) => item.id !== id)

export function moving<Item>(items: readonly Item[], from: number, to: number) {
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
