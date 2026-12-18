import {
  QUANTITY_MAX,
  QUANTITY_MIN,
  type BatchItem,
  type PhotoRecapProduct,
  type RecapItem,
  type StockAmount,
  type StockPlace,
  type StockPlaces,
} from '../../api/ressources/stock'
import { fridge } from '../../textes/fridge'

const errors = fridge.add.error

/** Les valeurs par part, données par Popote ou lues sur l'étiquette : seules elles font d'une ligne des parts (un plat tout prêt). */
export interface DishValues {
  kcalPerPart: string
  proteinPerPart: string
  estimated: boolean
}

/** Une chose à ranger. Les champs gardent ce qui est écrit, tel quel, jusqu'à « Ranger ». */
export interface NewLine {
  kind: 'new'
  /** Celui du plat ou du produit créé : il naît avec la ligne, et le lot le garde d'un essai à l'autre. */
  id: string
  checked: boolean
  name: string
  place: StockPlace
  /** Les parts d'un plat, la quantité d'un produit ; vide, un produit qu'on ne compte pas. */
  quantity: string
  unit: string
  bestBefore: string
  dish: DishValues | null
  asDish: boolean
  /** Le nom est dans « Nos produits ». */
  known: boolean
  /** Lue sur une photo : vue (`sure`) ou devinée (`guess`) ; nul pour une ligne dite ou écrite. */
  seen: PhotoRecapProduct['confidence'] | null
  /** Lue sur une photo, ce produit est déjà au même lieu. */
  alreadyThere: boolean
}

/** Un produit déjà rangé dont la quantité change : l'avant vient du frigo, jamais de Popote. */
export interface ChangeLine {
  kind: 'change'
  id: string
  checked: boolean
  name: string
  place: StockPlace
  /** Nul : Popote ne l'a pas trouvé, la ligne ne se range pas. */
  productId: string | null
  version: number | null
  before: StockAmount | null
  /** Ce qu'il en reste ; vide, « Combien ? » ; zéro, il est fini. */
  left: string
  unit: string | null
}

export type TicketLine = NewLine | ChangeLine
export type LineField = 'name' | 'quantity' | 'unit' | 'left' | 'kcal' | 'protein' | 'bestBefore'
export type LineErrors = Partial<Record<LineField, string>>

const written = (value: number | null) => (value === null ? '' : String(value).replace('.', ','))

/** Une ligne écrite à la main (« + Ajouter ce que j'ai oublié », « À la main ») : un produit du frigo, à nommer. */
export const blankLine = (): NewLine => ({
  kind: 'new',
  id: crypto.randomUUID(),
  checked: true,
  name: '',
  place: 'fridge',
  quantity: '',
  unit: '',
  bestBefore: '',
  dish: null,
  asDish: false,
  known: false,
  seen: null,
  alreadyThere: false,
})

/** Le produit appris sur son étiquette (§ 11.3) : connu, il reste à dire combien il y en a ; rien n'est coché d'avance. */
export const labelLine = (name: string, unit: string | null): NewLine => ({
  ...blankLine(),
  checked: false,
  name,
  unit: unit ?? '',
  known: true,
})

/** « Un plat tout prêt » : des parts à nommer, aux valeurs lues sur l'étiquette tant que la personne ne les dit pas estimées. */
export const readyDishLine = (): NewLine => ({ ...blankLine(), asDish: true, dish: { kcalPerPart: '', proteinPerPart: '', estimated: false } })

/** Le récapitulatif de Popote en lignes. Un produit qu'elle n'a pas trouvé, ou dont elle ne sait pas combien il reste, n'est pas coché. */
export function linesOf(items: readonly RecapItem[]): TicketLine[] {
  return items.map((item): TicketLine => {
    switch (item.type) {
      case 'dish':
        return {
          ...blankLine(),
          name: item.label,
          place: item.place,
          quantity: String(item.parts),
          dish: { kcalPerPart: written(item.kcal_per_part), proteinPerPart: written(item.protein_per_part), estimated: item.values === 'estimated' },
          asDish: true,
          known: item.values === 'known',
        }
      case 'product':
        return { ...blankLine(), name: item.name, place: item.place, quantity: written(item.quantity), unit: item.unit ?? '', known: item.values === 'known' }
      case 'stock_change': {
        const left = item.after === null ? '0' : written(item.after.quantity)
        return {
          kind: 'change',
          id: crypto.randomUUID(),
          checked: item.product_id !== null && left !== '',
          name: item.name,
          place: item.place,
          productId: item.product_id,
          version: item.product_version,
          before: item.before,
          left,
          unit: item.after?.unit ?? item.before?.unit ?? null,
        }
      }
    }
  })
}

/** Ce que Popote voit sur une photo : des produits, aucun coché d'avance, même vu, même sûr (une consigne lue n'est qu'une ligne). */
export const photoLinesOf = (items: readonly PhotoRecapProduct[]): NewLine[] =>
  items.map((item) => ({
    ...blankLine(),
    checked: false,
    name: item.name,
    place: item.place,
    quantity: written(item.quantity),
    unit: item.unit ?? '',
    known: item.values === 'known',
    seen: item.confidence,
    alreadyThere: item.already_there,
  }))

// Les milliers se séparent d'une espace, simple, insécable ou fine insécable (celle que l'appli écrit elle-même : « 1 000 »).
const FRENCH_NUMBER = /^(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,](\d+))?$/

/** Un nombre écrit à la française (« 1,5 », « 1 000 ») ; `null` si ce n'en est pas un. */
export function numberOf(text: string): number | null {
  const match = FRENCH_NUMBER.exec(text.trim())
  if (match === null) return null
  const [, whole, decimals] = match
  return Number(`${whole!.replace(/\D/g, '')}.${decimals ?? '0'}`)
}

const FOUR_DIGIT_YEAR = /^\d{4}-\d{2}-\d{2}$/

const within = (value: number | null, min: number, max: number) => value !== null && value >= min && value <= max

/**
 * Ce qui empêche de ranger une ligne cochée, champ par champ ; une ligne décochée ne se range pas, elle n'a rien à corriger. `today` :
 * le jour de l'API à Paris, qui refuse un plat tout prêt à la date passée ; inconnu (le frigo pas encore lu), c'est elle qui juge.
 */
export function errorsOf(line: TicketLine, today: string | null): LineErrors {
  if (!line.checked) return {}
  const found: LineErrors = {}
  const name = line.name.trim()
  if (name.length === 0 || name.length > 80) found.name = errors.name
  if (line.kind === 'change') {
    if (!within(numberOf(line.left), 0, QUANTITY_MAX)) found.left = errors.left
    return found
  }
  // Le champ date accepte une année à 5 ou 6 chiffres, que l'API refuse : la date s'arrête au 31 décembre 9999.
  if (line.bestBefore !== '' && !FOUR_DIGIT_YEAR.test(line.bestBefore)) found.bestBefore = errors.yearDigits
  const quantity = numberOf(line.quantity)
  if (line.asDish) {
    if (quantity === null || !Number.isInteger(quantity) || !within(quantity, 1, 50)) found.quantity = errors.parts
    if (line.dish !== null) {
      const kcal = numberOf(line.dish.kcalPerPart)
      if (kcal === null || !Number.isInteger(kcal) || !within(kcal, 0, 5000)) found.kcal = errors.kcal
      if (!within(numberOf(line.dish.proteinPerPart), 0, 500)) found.protein = errors.protein
    }
    // Les dates s'écrivent AAAA-MM-JJ : leur ordre est celui des chaînes.
    if (today !== null && line.bestBefore !== '' && line.bestBefore < today) found.bestBefore = errors.pastDate
  } else if (line.quantity.trim() === '') {
    if (line.unit.trim() !== '') found.quantity = errors.unitWithoutQuantity
  } else if (!within(quantity, QUANTITY_MIN, QUANTITY_MAX)) found.quantity = errors.quantity
  return found
}

/** Une ligne cochée et sans erreur (`errorsOf`), en ligne du lot. */
export function itemOf(line: TicketLine): BatchItem {
  if (line.kind === 'change') {
    const target = { type: 'stock_change' as const, product_id: line.productId!, product_version: line.version! }
    const left = numberOf(line.left)!
    return left === 0 ? { ...target, change: 'finish' } : { ...target, change: 'set', quantity: left }
  }
  const common = { id: line.id, label: line.name.trim(), best_before: line.bestBefore === '' ? null : line.bestBefore }
  if (line.asDish && line.dish !== null && line.place !== 'pantry') {
    const { kcalPerPart, proteinPerPart, estimated } = line.dish
    const parts = numberOf(line.quantity)!
    return {
      ...common,
      type: 'dish',
      place: line.place,
      parts,
      kcal_per_part: numberOf(kcalPerPart)!,
      protein_per_part: numberOf(proteinPerPart)!,
      values_estimated: estimated,
    }
  }
  const unit = line.unit.trim()
  return { ...common, type: 'product', place: line.place, quantity: numberOf(line.quantity), unit: unit === '' ? null : unit }
}

/**
 * Recale les produits changés sur les trois lieux relus : leur version, leur lieu et ce qu'il en reste. Un produit parti entre-temps
 * redevient « pas trouvé », décoché.
 */
export function rebase(lines: readonly TicketLine[], places: StockPlaces): TicketLine[] {
  const products = (['fridge', 'freezer', 'pantry'] as const).flatMap((place) => places[place].products.map((product) => ({ place, product })))
  return lines.map((line) => {
    if (line.kind !== 'change' || line.productId === null) return line
    const found = products.find(({ product }) => product.product_id === line.productId)
    if (found === undefined) return { ...line, productId: null, version: null, before: null, checked: false }
    const { place, product } = found
    return { ...line, place, version: product.version, before: { quantity: product.quantity, unit: product.unit } }
  })
}
