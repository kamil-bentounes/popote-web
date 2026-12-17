import { useState, type FormEvent } from 'react'
import type { DayLine, LineQuantity } from '../../api/ressources/day'
import { StrongPhrase } from '../../budget/StrongPhrase'
import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { Sheet } from '../../ui/Sheet'
import { useBackCloses } from '../../ui/useBackCloses'
import { WriteLine } from '../meal/WriteLine'
import { StepHeading } from '../StepHeading'
import type { DayWrites, EditableLine } from './useDayWrites'

const GRAMS = 'g'
const MAX_GRAMS = 5000
const MAX_PIECES = 20

/** Des grammes au dixième, de 0,1 à 5 000 ; `null` sinon. La virgule française vaut le point. */
function gramsOf(text: string): number | null {
  const grams = Math.round(Number(text.replace(',', '.')) * 10) / 10
  return Number.isFinite(grams) && grams >= 0.1 && grams <= MAX_GRAMS ? grams : null
}

/**
 * La feuille d'une ligne (§ 6) : changer sa quantité, en grammes ou au compteur dans son unité ; l'enregistrer ; la retirer. Une part
 * mangée n'a pas de quantité : elle se retire seulement. Revenue au frigo après sa date, elle demande « Tu l'as jetée ? ».
 */
export function LineSheet({ line, writes, open, onClose, afterClose }: { line: EditableLine; writes: DayWrites; open: boolean; onClose: () => void; afterClose: () => void }) {
  useBackCloses('line', open, onClose)
  return (
    <Sheet open={open} onClose={onClose} afterClose={afterClose} title={line.label}>
      <div className="mt-3 flex flex-col gap-3">
        {writes.said !== null && (
          <p>
            <StrongPhrase phrase={writes.said} />
          </p>
        )}
        {writes.discard === null ? (
          // Une ligne relue à une autre version (changée ailleurs) repart de sa nouvelle quantité.
          <LineEditor key={line.line_version} line={line} writes={writes} onClose={onClose} />
        ) : (
          <>
            {/* La question remplace le bouton « Retirer » touché : elle prend son focus. */}
            <StepHeading id="discard">
              <StrongPhrase phrase={texts.day.discarded} />
            </StepHeading>
            <div className="flex flex-wrap gap-2">
              <Button variant="jaune" busy={writes.busy} onClick={writes.discardPortion}>
                {texts.day.discardedYes}
              </Button>
              <Button variant="blanc" busy={writes.busy} onClick={writes.keepPortion}>
                {texts.day.discardedNo}
              </Button>
            </div>
          </>
        )}
        <WriteLine change={writes} />
      </div>
    </Sheet>
  )
}

function LineEditor({ line, writes, onClose }: { line: EditableLine; writes: DayWrites; onClose: () => void }) {
  const quantity = line.quantity
  const [grams, setGrams] = useState(quantity === null ? '' : String(quantity.amount))
  const [pieces, setPieces] = useState(quantity?.amount ?? 1)
  const [invalid, setInvalid] = useState(false)

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (quantity === null) return
    const amount = quantity.unit === GRAMS ? gramsOf(grams) : pieces
    if (amount === null) {
      setInvalid(true)
      return
    }
    if (amount === quantity.amount) onClose()
    else writes.change(line, { amount, unit: quantity.unit } satisfies LineQuantity)
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={save} noValidate>
      {quantity !== null &&
        (quantity.unit === GRAMS ? (
          <Field
            label={texts.day.line.grams}
            type="number"
            inputMode="decimal"
            autoComplete="off"
            min={0.1}
            max={MAX_GRAMS}
            step={0.1}
            value={grams}
            erreur={invalid ? texts.day.line.gramsInvalid : undefined}
            onChange={(event) => {
              setGrams(event.target.value)
              setInvalid(false)
            }}
          />
        ) : (
          <Counter unit={quantity.unit} count={pieces} onCount={setPieces} />
        ))}
      <div className="flex flex-wrap gap-2">
        {quantity !== null && (
          <Button type="submit" variant="jaune" busy={writes.busy}>
            {texts.day.line.save}
          </Button>
        )}
        <Button variant="danger" busy={writes.busy} onClick={() => writes.remove(line)}>
          {texts.day.line.remove}
        </Button>
      </div>
    </form>
  )
}

/** Le compteur d'une ligne en pièces : un entier de 1 à 20, dans l'unité de la ligne. À sa borne, un bouton attend sans quitter le focus. */
function Counter({ unit, count, onCount }: { unit: string; count: number; onCount: (count: number) => void }) {
  return (
    <fieldset className="flex items-center gap-3">
      <legend className="sr-only">{texts.day.line.count(unit)}</legend>
      <Button variant="blanc" size="petit" aria-label={texts.day.line.fewer} pause={count <= 1} onClick={() => onCount(count - 1)}>
        −
      </Button>
      <output className="titre min-w-16 text-center font-extrabold">{texts.day.quantity(count, unit)}</output>
      <Button variant="blanc" size="petit" aria-label={texts.day.line.more} pause={count >= MAX_PIECES} onClick={() => onCount(count + 1)}>
        +
      </Button>
    </fieldset>
  )
}

/** Une ligne se change si elle vient d'une saisie (elle a sa version) et que le jour se change encore. */
export const isEditable = (line: DayLine, writable: boolean): line is EditableLine => writable && line.editable && line.line_version !== null
