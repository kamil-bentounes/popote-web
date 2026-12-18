import { useState, type FormEvent } from 'react'
import type { ReceiptDraftLine, ReceiptLine } from '../api/ressources/receipts'
import { receipt as texts } from '../textes/receipt'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { useFocusFirstInvalid } from '../ui/useFocusFirstInvalid'

/** Les 80 caractères d'un libellé, que l'API compte après avoir resserré ses espaces. */
const LABEL_MAX = 80

/** « 2,95 », « 2.95 », « -0,50 » pour une remise : au plus 999,99 € dans un sens ou dans l'autre, comme l'API. */
const PRICE = /^(-?)(\d{1,3})(?:[.,](\d{1,2}))?$/

/** Le prix tapé en centimes ; rien de tapé, pas de prix ; ce qui n'est pas un prix, `undefined`. Sans flottant : « 0,29 » vaut 29. */
function centsOf(typed: string): number | null | undefined {
  const trimmed = typed.trim()
  if (trimmed === '') return null
  const parts = PRICE.exec(trimmed)
  if (parts === null) return undefined
  const [, sign, euros, cents = ''] = parts
  const value = Number(euros) * 100 + Number(cents.padEnd(2, '0'))
  return sign === '-' ? -value : value
}

/** Le prix tel qu'il se retape : « 2,95 », « -0,50 ». */
const typedPrice = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2).replace('.', ','))

interface ReceiptLineSheetProps {
  line: ReceiptDraftLine | null
  open: boolean
  onClose: () => void
  onChange: (line: ReceiptLine) => void
  onRemove: () => void
  /** Après la fermeture, quand le navigateur a rendu le focus : la ligne touchée a pu partir avec la correction. */
  afterClose: () => void
}

/** Corriger une ligne lue (§ 13) : ce qui est écrit et son prix ; ou la retirer, si ce n'est pas un achat. */
export function ReceiptLineSheet({ line, open, onClose, onChange, onRemove, afterClose }: ReceiptLineSheetProps) {
  useBackCloses('receiptLine', open, onClose)
  // Chaque ouverture repart de la ligne telle qu'elle est lue.
  const [opening, setOpening] = useState(0)
  return (
    <Sheet
      open={open}
      onClose={onClose}
      afterClose={() => {
        setOpening((count) => count + 1)
        afterClose()
      }}
      title={texts.sheet.title}
    >
      {line !== null && <LineForm key={opening} line={line} onChange={onChange} onRemove={onRemove} />}
    </Sheet>
  )
}

function LineForm({ line, onChange, onRemove }: Pick<ReceiptLineSheetProps, 'onChange' | 'onRemove'> & { line: ReceiptDraftLine }) {
  const [label, setLabel] = useState(line.label)
  const [price, setPrice] = useState(typedPrice(line.price_cents))
  const [errors, setErrors] = useState<{ label?: string; price?: string }>({})
  const { form, refused } = useFocusFirstInvalid<HTMLFormElement>()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const said = label.trim().replace(/\s+/g, ' ')
    const cents = centsOf(price)
    const found = { label: said === '' ? texts.sheet.noLabel : undefined, price: cents === undefined ? texts.sheet.badPrice : undefined }
    setErrors(found)
    if (found.label !== undefined || cents === undefined) return refused()
    onChange({ label: said, quantity: line.quantity, unit: line.unit, price_cents: cents })
  }

  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={texts.sheet.label}
        autoComplete="off"
        maxLength={LABEL_MAX}
        value={label}
        erreur={errors.label}
        onChange={(event) => setLabel(event.target.value)}
      />
      <Field
        label={texts.sheet.price}
        autoComplete="off"
        // Sans `inputMode="decimal"` : le pavé numérique de l'iPhone n'a pas de signe moins, et une remise s'écrit « -0,50 ».
        aide={texts.sheet.priceHelp}
        value={price}
        erreur={errors.price}
        onChange={(event) => setPrice(event.target.value)}
      />
      <Button type="submit">{texts.sheet.submit}</Button>
      <Button variant="blanc" onClick={onRemove}>
        {texts.sheet.remove}
      </Button>
    </form>
  )
}
