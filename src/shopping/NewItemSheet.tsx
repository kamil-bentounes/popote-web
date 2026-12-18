import { useState, type FormEvent } from 'react'
import type { Quantity } from '../api/ressources/shopping'
import { Choices } from '../budget/setup/Choices'
import { shopping as texts } from '../textes/shopping'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { useFocusFirstInvalid } from '../ui/useFocusFirstInvalid'

/** Les 80 caractères d'un nom d'article, que l'API compte après avoir resserré ses espaces. */
const NAME_MAX = 80

/** Ce qu'on dit en ajoutant un article : un poids, un volume ou des pièces ; les contenants (« 2 boîtes ») viennent des recettes. */
type AddedUnit = keyof typeof texts.add.units

const UNITS = (Object.keys(texts.add.units) as AddedUnit[]).map((unit) => ({ value: unit, text: texts.add.units[unit] }))

// Les milliers se séparent d'une espace, simple, insécable ou fine, comme la feuille écrit elle-même son plafond
// (« Au plus 1 000 pièces. »).
const AMOUNT = /^(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d*)(?:[.,](\d+))?$/

/** « 20,5 », « 20.5 » ou « 1 000 » ; rien de dit, pas de quantité ; ce qui n'est pas un nombre plus grand que zéro, `undefined`. */
function amountOf(typed: string): number | null | undefined {
  const trimmed = typed.trim()
  if (trimmed === '') return null
  const match = AMOUNT.exec(trimmed)
  if (match === null) return undefined
  const [, whole = '', decimals = '0'] = match
  const amount = Number(`${whole.replace(/\D/g, '')}.${decimals}`)
  return amount > 0 ? amount : undefined
}

/** Ce que l'API prend au plus d'un article (`TAKEN_LIMITS`) : au-delà, elle le refuse. */
const AMOUNT_MAX = { g: 100_000, cl: 10_000, piece: 1_000 } satisfies Record<AddedUnit, number>

const grouped = new Intl.NumberFormat('fr-FR')

/** Le dixième, que la liste écrit et que l'API prend au plus fin : « 0,0001 g » s'y lirait « 0 g ». */
const isTenth = (amount: number) => amount >= 0.1 && Number(amount.toFixed(1)) === amount

/**
 * Ce qui ne va pas dans la quantité lue : l'API arrondirait des pièces à virgule sans le dire, et refuserait plus fin que le
 * dixième ou plus que son plafond.
 */
function amountError(amount: number | null | undefined, unit: AddedUnit) {
  if (amount === undefined) return texts.add.badQuantity
  if (amount === null) return undefined
  if (unit === 'piece' && !Number.isInteger(amount)) return texts.add.wholePieces
  if (!isTenth(amount)) return texts.add.tooFine(texts.add.units[unit])
  if (amount > AMOUNT_MAX[unit]) return texts.add.tooMuch(`${grouped.format(AMOUNT_MAX[unit])} ${texts.add.units[unit]}`)
  return undefined
}

interface NewItemSheetProps {
  open: boolean
  onClose: () => void
  onAdd: (name: string, quantity: Quantity | null) => void
}

/** « Ajouter un article » (§ 9.3) : un nom, une quantité facultative. Le rayon, l'API le devine ; il se change ensuite sur la ligne. */
export function NewItemSheet({ open, onClose, onAdd }: NewItemSheetProps) {
  useBackCloses('newItem', open, onClose)
  // Chaque ouverture repart d'un formulaire vide.
  const [opening, setOpening] = useState(0)
  return (
    <Sheet open={open} onClose={onClose} afterClose={() => setOpening((count) => count + 1)} title={texts.add.open}>
      <NewItemForm
        key={opening}
        onAdd={(name, quantity) => {
          onClose()
          onAdd(name, quantity)
        }}
      />
    </Sheet>
  )
}

function NewItemForm({ onAdd }: Pick<NewItemSheetProps, 'onAdd'>) {
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [unit, setUnit] = useState<AddedUnit>('piece')
  const [errors, setErrors] = useState<{ name?: string; amount?: string }>({})
  const { form, refused } = useFocusFirstInvalid<HTMLFormElement>()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const said = name.trim().replace(/\s+/g, ' ')
    const parsed = amountOf(amount)
    const found = { name: said === '' ? texts.add.noName : undefined, amount: amountError(parsed, unit) }
    setErrors(found)
    if (found.name !== undefined || found.amount !== undefined || parsed === undefined) return refused()
    onAdd(said, parsed === null ? null : { amount: parsed, unit })
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={texts.add.name}
        autoComplete="off"
        maxLength={NAME_MAX}
        value={name}
        erreur={errors.name}
        onChange={(event) => setName(event.target.value)}
      />
      <Field
        label={texts.add.quantity}
        autoComplete="off"
        inputMode="decimal"
        value={amount}
        erreur={errors.amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <Choices legend={texts.add.unit} name="unit" options={UNITS} value={unit} onChange={setUnit} />
      <Button type="submit">{texts.add.submit}</Button>
    </form>
  )
}
