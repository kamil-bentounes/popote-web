/*
 * La charge d'un bloc `recapitulatif` (`popote-api`, `ia/blocs.py`, `MealRecap`). L'OpenAPI la type, mais un modèle de langage la
 * compose : elle est relue champ par champ, et une charge mal formée n'est pas montrée du tout. En montrer une partie, ce serait
 * valider des lignes que la personne n'a pas vues : la validation écrit ce que le serveur a composé, tout le bloc.
 */

import type { Block } from '../api/ressources/assistant'

export type Meal = 'lunch' | 'dinner'
export type Mark = 'compris' | 'estime' | 'a_preciser'
export type Unit = 'g' | 'piece' | 'portion'

export interface Quantity {
  value: number
  unit: Unit
}

/** Une réponse proposée : l'écran envoie ce qu'elle pose sans lire son libellé ; ni repas ni quantité, c'est « Autre ». */
export interface Choice {
  label: string
  meal: Meal | null
  quantity: Quantity | null
}

export interface Question {
  text: string
  answers: Choice[]
}

export interface RecapLine {
  id: string
  mark: Mark
  label: string
  quantity: Quantity | null
  kcal: number | null
  protein_g: number | null
  question: Question | null
  already_noted: boolean
  /** Un produit vendu avec son étiquette ; faux pour un fruit, un plat maison ou servi. */
  packaged: boolean
}

export interface Recap {
  /** `null` : le repas n'est pas dit, `question` le demande. */
  meal: Meal | null
  lines: RecapLine[]
  total: { kcal: number; protein_g: number }
  missing: number
  question: Question | null
}

/** Popote attend une réponse (le repas, ou une ligne à préciser) : le récapitulatif ne se valide pas encore (spec § 7). */
export const asksSomething = (recap: Recap) => recap.question !== null || recap.lines.some((line) => line.question !== null)

/** Popote demande les valeurs de la ligne, sans réponse à proposer. Une quantité à préciser en propose toujours. */
export const asksValues = (line: RecapLine) => line.question !== null && line.question.answers.length === 0

/** Une ligne que l'étiquette de son produit rend exacte (spec § 5.4, § 5.6) : un produit emballé, estimé ou sans valeurs. */
export const learnsFromLabel = (line: RecapLine) => line.packaged && (line.mark === 'estime' || asksValues(line))

/** Un récapitulatif qu'un « oui » peut valider (spec § 7) : en attente, validable, lisible, et qui ne demande plus rien. */
export function awaitsValidation(block: Block): boolean {
  if (block.kind !== 'recapitulatif' || block.state !== 'pending' || !block.can_validate) return false
  const recap = readRecap(block.content)
  return recap !== null && !asksSomething(recap)
}

class Malformed extends Error {}

const MARKS: readonly Mark[] = ['compris', 'estime', 'a_preciser']
const UNITS: readonly Unit[] = ['g', 'piece', 'portion']
const MEALS: readonly Meal[] = ['lunch', 'dinner']

export function readRecap(content: unknown): Recap | null {
  try {
    const target = nullable(field(content, 'target'), (value) => oneOf(field(value, 'meal'), MEALS))
    const lines = field(content, 'lines')
    if (!Array.isArray(lines) || lines.length === 0) throw new Malformed()
    const total = field(content, 'total')
    return {
      meal: target,
      lines: lines.map(lineOf),
      total: { kcal: count(field(total, 'kcal')), protein_g: count(field(total, 'protein_g')) },
      missing: count(field(content, 'missing')),
      question: nullable(field(content, 'question'), questionOf),
    }
  } catch (error) {
    if (error instanceof Malformed) return null
    throw error
  }
}

function lineOf(value: unknown): RecapLine {
  const label = field(value, 'label')
  const id = field(value, 'id')
  const alreadyNoted = field(value, 'already_noted')
  const said = field(value, 'packaged')
  // Un bloc composé avant ce champ n'en a pas : il vaut alors son défaut dans l'API.
  const packaged = said === undefined ? true : said
  if (typeof id !== 'string' || typeof label !== 'string' || label === '' || typeof alreadyNoted !== 'boolean' || typeof packaged !== 'boolean') throw new Malformed()
  return {
    id,
    mark: oneOf(field(value, 'mark'), MARKS),
    label,
    quantity: nullable(field(value, 'quantity'), quantityOf),
    kcal: nullable(field(value, 'kcal'), count),
    protein_g: nullable(field(value, 'protein_g'), count),
    question: nullable(field(value, 'question'), questionOf),
    already_noted: alreadyNoted,
    packaged,
  }
}

function quantityOf(value: unknown): Quantity {
  const amount = count(field(value, 'value'))
  if (amount === 0) throw new Malformed()
  return { value: amount, unit: oneOf(field(value, 'unit'), UNITS) }
}

function questionOf(value: unknown): Question {
  const text = field(value, 'text')
  const answers = field(value, 'answers')
  if (typeof text !== 'string' || !Array.isArray(answers)) throw new Malformed()
  return { text, answers: answers.map(choiceOf) }
}

function choiceOf(value: unknown): Choice {
  const label = field(value, 'label')
  if (typeof label !== 'string' || label === '') throw new Malformed()
  return {
    label,
    meal: nullable(field(value, 'meal'), (meal) => oneOf(meal, MEALS)),
    quantity: nullable(field(value, 'quantity'), quantityOf),
  }
}

const field = (value: unknown, name: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined)

function nullable<Value>(value: unknown, read: (value: unknown) => Value): Value | null {
  return value === null ? null : read(value)
}

function oneOf<Value extends string>(value: unknown, values: readonly Value[]): Value {
  if (!values.includes(value as Value)) throw new Malformed()
  return value as Value
}

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Malformed()
  return value
}
