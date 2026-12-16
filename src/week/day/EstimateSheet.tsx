import { useRef, useState, type FormEvent } from 'react'
import type { LineValues } from '../../api/ressources/day'
import { StrongPhrase } from '../../budget/StrongPhrase'
import { numberOf } from '../../fridge/add/ticketLines'
import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { Sheet } from '../../ui/Sheet'
import { WriteLine } from '../meal/WriteLine'
import { StepHeading } from '../StepHeading'
import type { DayWrites, EditableLine } from './useDayWrites'

// Les bornes d'une ligne libre (`LineValues`) : des kcal entières, des protéines au dixième.
const MAX_KCAL = 5000
const MAX_PROTEIN = 500

function kcalOf(text: string): number | null {
  const kcal = numberOf(text)
  return kcal !== null && Number.isInteger(kcal) && kcal <= MAX_KCAL ? kcal : null
}

function proteinOf(text: string): number | null {
  const protein = numberOf(text)
  return protein !== null && protein <= MAX_PROTEIN ? Math.round(protein * 10) / 10 : null
}

/**
 * « estimé » (§ 6) : « Tu as les vraies valeurs ? ». « Non, ça ira » ferme ; « Je les donne » ouvre, dans la même feuille, les kcal et
 * les protéines de la ligne, envoyées à sa version lue. Fermée, la feuille repart de la question. Une part a les valeurs de son plat,
 * que l'API ne change pas d'ici : la feuille dit où elles se corrigent.
 */
export function EstimateSheet({ line, writes, open, onClose, afterClose }: { line: EditableLine; writes: DayWrites; open: boolean; onClose: () => void; afterClose: () => void }) {
  const [giving, setGiving] = useState(false)
  return (
    <Sheet open={open} onClose={onClose} afterClose={afterClose} title={texts.day.estimate.title}>
      {line.kind === 'portion' ? (
        <>
          <p className="mt-3">{texts.day.estimate.portion}</p>
          <div className="mt-4">
            <Button variant="jaune" onClick={onClose}>
              {texts.day.estimate.understood}
            </Button>
          </div>
        </>
      ) : giving ? (
        <div className="mt-3 flex flex-col gap-3">
          <StepHeading id="values">{texts.day.estimate.values}</StepHeading>
          {writes.said !== null && (
            <p>
              <StrongPhrase phrase={writes.said} />
            </p>
          )}
          <ValuesForm line={line} writes={writes} />
          <WriteLine change={writes} />
        </div>
      ) : (
        <>
          <p className="mt-3">{texts.day.estimate.question}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="blanc" onClick={onClose}>
              {texts.day.estimate.fine}
            </Button>
            <Button variant="jaune" onClick={() => setGiving(true)}>
              {texts.day.estimate.give}
            </Button>
          </div>
        </>
      )}
    </Sheet>
  )
}

function ValuesForm({ line, writes }: { line: EditableLine; writes: DayWrites }) {
  const [kcal, setKcal] = useState('')
  const [protein, setProtein] = useState('')
  const [invalid, setInvalid] = useState({ kcal: false, protein: false })
  const kcalField = useRef<HTMLInputElement>(null)
  const proteinField = useRef<HTMLInputElement>(null)

  const save = (event: FormEvent) => {
    event.preventDefault()
    const values: { [Key in keyof LineValues]: number | null } = { kcal: kcalOf(kcal), protein_g: proteinOf(protein) }
    if (values.kcal === null || values.protein_g === null) {
      setInvalid({ kcal: values.kcal === null, protein: values.protein_g === null })
      ;(values.kcal === null ? kcalField : proteinField).current?.focus()
      return
    }
    writes.giveValues(line, { kcal: values.kcal, protein_g: values.protein_g })
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={save} noValidate>
      <Field
        ref={kcalField}
        label={texts.day.estimate.kcal}
        autoComplete="off"
        inputMode="numeric"
        value={kcal}
        erreur={invalid.kcal ? texts.day.estimate.kcalInvalid : undefined}
        onChange={(event) => {
          setKcal(event.target.value)
          setInvalid((current) => ({ ...current, kcal: false }))
        }}
      />
      <Field
        ref={proteinField}
        label={texts.day.estimate.protein}
        autoComplete="off"
        inputMode="decimal"
        value={protein}
        erreur={invalid.protein ? texts.day.estimate.proteinInvalid : undefined}
        onChange={(event) => {
          setProtein(event.target.value)
          setInvalid((current) => ({ ...current, protein: false }))
        }}
      />
      <Button type="submit" variant="jaune" className="self-start" busy={writes.busy}>
        {texts.day.line.save}
      </Button>
    </form>
  )
}
