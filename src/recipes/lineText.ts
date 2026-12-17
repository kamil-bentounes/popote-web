import { LINE_MAX } from '../api/ressources/recipe-drafts'
import { parseNumber } from './numbers'

interface Amount {
  quantity: number | null
  unit: string | null
}

const LEADING_NUMBER = /^(\d+(?:[.,]\d+)?)(\s*)/
// Comme on l'écrit à la main : « 1,5 », « 1500 », jamais « 1 500 » ni « 1e-7 ».
const handwritten = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 20, useGrouping: false })

/**
 * La ligne telle qu'elle s'écrit avec sa quantité et son unité corrigées : « 800 g de courgettes » passé à 1 kg devient
 * « 1 kg de courgettes ». Elle n'est réécrite que si elle commence par la quantité lue, suivie de l'unité lue quand
 * l'unité change, et si elle tient encore dans sa longueur ; sinon elle reste telle quelle.
 */
export function rewrittenLine(line: Amount & { text: string }, after: Amount): string {
  const rewritten = rewrite(line, after)
  return rewritten.length <= LINE_MAX ? rewritten : line.text
}

function rewrite(line: Amount & { text: string }, after: Amount): string {
  const number = LEADING_NUMBER.exec(line.text)
  if (line.quantity === null || after.quantity === null || number === null) return line.text
  if (parseNumber(number[1]!) !== line.quantity) return line.text
  const rest = line.text.slice(number[0].length)
  const written = `${handwritten.format(after.quantity)}${number[2]}`
  if (after.unit === line.unit) return written + rest
  if (line.unit === null || after.unit === null || !startsWithWord(rest, line.unit)) return line.text
  return written + after.unit + rest.slice(line.unit.length)
}

/**
 * La quantité d'une ligne réécrite à la main dont seul le nombre de tête a changé : « 3 carottes » devenu « 4 carottes » dit 4.
 * Lue seulement si l'ancienne ligne commençait par sa quantité ; sinon `null`.
 */
export function rewrittenQuantity(line: Amount & { text: string }, text: string): number | null {
  const before = LEADING_NUMBER.exec(line.text)
  const after = LEADING_NUMBER.exec(text)
  if (before === null || after === null || parseNumber(before[1]!) !== line.quantity) return null
  return text.slice(after[0].length) === line.text.slice(before[0].length) ? parseNumber(after[1]!) : null
}

/** Le nombre par lequel la ligne commence, tel qu'il est écrit (« 1,5 » de « 1,5 l de lait »), ou `null`. */
export function leadingNumber(text: string): string | null {
  return LEADING_NUMBER.exec(text)?.[1] ?? null
}

/** Si la ligne commence par sa quantité (« 800 g de courgettes ») : rien n'a à la redire à côté d'elle. */
export function writesItsQuantity(line: Amount & { text: string }): boolean {
  const number = LEADING_NUMBER.exec(line.text)
  return number !== null && parseNumber(number[1]!) === line.quantity
}

const startsWithWord = (text: string, word: string) =>
  text.toLocaleLowerCase('fr').startsWith(word.toLocaleLowerCase('fr')) && !/^\p{L}/u.test(text.slice(word.length))
