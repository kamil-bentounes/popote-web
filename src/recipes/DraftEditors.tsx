import { useContext, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { FoodReference } from '../api/ressources/food-references'
import {
  LINE_MAX,
  STEP_MAX,
  TITLE_MAX,
  UNIT_MAX,
  type DraftIngredient,
  type DraftStep,
  type IngredientEdit,
  type StepEdit,
} from '../api/ressources/recipe-drafts'
import { Choices } from '../budget/setup/Choices'
import { draftEdits as texts, draftQuestions } from '../textes/recipe-drafts'
import { recipeSheet } from '../textes/recipes'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { FoodSearch } from './FoodSearch'
import { leadingNumber, rewrittenLine, rewrittenQuantity, writesItsQuantity } from './lineText'
import { fits, MINUTES, parseNumber, QUANTITY, SERVINGS, type NumberBounds } from './numbers'
import { UnsavedEditContext } from './unsavedEdit'

const TEMPERATURE: NumberBounds = { low: 0, lowExcluded: false, high: 1000, whole: true }

/** Un champ facultatif : vide, il vaut `null` ; sinon un nombre dans ses bornes, ou `undefined` s'il n'en est pas un. */
function optionalNumber(text: string, bounds: NumberBounds) {
  if (text.trim() === '') return null
  const value = parseNumber(text)
  return fits(value, bounds) ? value : undefined
}

const shown = (value: number | null) => (value === null ? '' : String(value))
const trimmedOrNull = (text: string) => {
  const trimmed = text.trim()
  return trimmed === '' ? null : trimmed
}

interface EditFormProps {
  label: string
  busy: boolean
  onSave: () => void
  onCancel: () => void
  onRemove?: () => void
  children: ReactNode
}

/**
 * Une ligne ouverte (spec § 8.4) : ses champs, « Enregistrer », « Retirer » s'il y a de quoi, « Annuler ». Échap referme sans rien
 * envoyer ; à l'ouverture, le focus va au premier champ. Une fois écrite, elle demande avant d'être jetée (`UnsavedEdit`).
 */
function EditForm({ label, busy, onSave, onCancel, onRemove, children }: EditFormProps) {
  const form = useRef<HTMLFormElement>(null)
  const unsaved = useContext(UnsavedEditContext)
  const asking = unsaved?.asking ?? false
  const keepButton = useRef<HTMLButtonElement>(null)
  const focusFirstField = () => form.current?.querySelector<HTMLElement>('input, textarea')?.focus()
  useEffect(focusFirstField, [])
  useEffect(() => {
    if (asking) keepButton.current?.focus()
  }, [asking])
  const keep = () => {
    unsaved?.keep()
    focusFirstField()
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSave()
  }
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    onCancel()
  }
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Échap n'est qu'un raccourci : « Annuler » fait de même
    <form
      ref={form}
      aria-label={label}
      noValidate
      onSubmit={submit}
      onKeyDown={escape}
      onChange={unsaved?.changed}
      className="flex w-full flex-col gap-3 py-2"
    >
      {children}
      {asking && (
        <fieldset className="rounded-petit bg-jaune-pale p-3">
          <legend className="float-left mb-2 w-full">
            <strong>{texts.unsaved.strong}</strong>
            {texts.unsaved.after}
          </legend>
          {/* Sous la légende flottante, pas à côté : un bloc `flex` se range à droite d'un flottant plutôt que de passer dessous. */}
          <div className="clear-left flex flex-wrap gap-2">
            <Button ref={keepButton} size="petit" onClick={keep}>
              {texts.keepWriting}
            </Button>
            <Button variant="blanc" size="petit" onClick={unsaved?.discard}>
              {texts.discard}
            </Button>
          </div>
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="petit" busy={busy}>
          {texts.save}
        </Button>
        {onRemove !== undefined && (
          <Button variant="blanc" size="petit" pause={busy} onClick={onRemove}>
            {texts.remove}
          </Button>
        )}
        <Button variant="blanc" size="petit" onClick={onCancel}>
          {texts.cancel}
        </Button>
      </div>
    </form>
  )
}

interface Editing<Value> {
  busy: boolean
  onSave: (value: Value) => void
  onCancel: () => void
}

export function TitleForm({ title, busy, onSave, onCancel }: Editing<string> & { title: string | null }) {
  const [text, setText] = useState(title ?? '')
  const [wrong, setWrong] = useState(false)
  const save = () => {
    const value = trimmedOrNull(text)
    if (value === null) return setWrong(true)
    onSave(value)
  }
  return (
    <EditForm label={texts.title} busy={busy} onSave={save} onCancel={onCancel}>
      <Field
        label={texts.title}
        autoComplete="off"
        maxLength={TITLE_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        erreur={wrong ? texts.write.title : undefined}
      />
    </EditForm>
  )
}

export function ServingsForm({ servings, busy, onSave, onCancel }: Editing<number> & { servings: number | null }) {
  const [text, setText] = useState(shown(servings))
  const [wrong, setWrong] = useState(false)
  const save = () => {
    const value = parseNumber(text)
    if (!fits(value, SERVINGS)) return setWrong(true)
    onSave(value)
  }
  return (
    <EditForm label={draftQuestions.servingsLabel} busy={busy} onSave={save} onCancel={onCancel}>
      <Field
        label={draftQuestions.servingsLabel}
        autoComplete="off"
        inputMode="numeric"
        value={text}
        onChange={(event) => setText(event.target.value)}
        erreur={wrong ? draftQuestions.bounds.servings : undefined}
        className="w-48"
      />
    </EditForm>
  )
}

/** Une ligne d'ingrédient, ou une neuve (`line` nulle) sous un identifiant tiré à l'ouverture. */
export function IngredientForm({
  line,
  busy,
  onSave,
  onCancel,
  onRemove,
}: Editing<IngredientEdit> & { line: DraftIngredient | null; onRemove?: () => void }) {
  const [id] = useState(() => line?.id ?? crypto.randomUUID())
  const [text, setText] = useState(line?.text ?? '')
  const [quantity, setQuantity] = useState(shown(line?.quantity ?? null))
  const [unit, setUnit] = useState(line?.unit ?? '')
  const [food, setFood] = useState<FoodReference | null>(line?.food ?? null)
  const [counted, setCounted] = useState(line?.counted ?? true)
  const [searching, setSearching] = useState(false)
  const [wrong, setWrong] = useState<{ field: 'text' | 'quantity'; message: string } | null>(null)
  const textField = useRef<HTMLInputElement>(null)
  const quantityField = useRef<HTMLInputElement>(null)
  const changeFoodButton = useRef<HTMLButtonElement>(null)

  const refuse = (field: 'text' | 'quantity', message: string) => {
    setWrong({ field, message })
    const target = field === 'text' ? textField : quantityField
    target.current?.focus()
  }
  const save = () => {
    const lineText = trimmedOrNull(text)
    if (lineText === null) return refuse('text', texts.write.line)
    const rewrittenFrom = line !== null && lineText !== line.text ? line : null
    // Seul le nombre de la ligne réécrit, quantité et unité laissées : la quantité le suit au lieu de le contredire.
    const amountUntouched = quantity === shown(line?.quantity ?? null) && unit === (line?.unit ?? '')
    const read = rewrittenFrom !== null && amountUntouched ? rewrittenQuantity(rewrittenFrom, lineText) : null
    const amount = read !== null && fits(read, QUANTITY) ? read : optionalNumber(quantity, QUANTITY)
    if (amount === undefined) return refuse('quantity', draftQuestions.bounds.quantity)
    const writtenNumber = line !== null && writesItsQuantity(line) ? leadingNumber(lineText) : null
    // Laissée telle quelle, la ligne suit une autre quantité (`rewrittenLine`), mais aucun nombre ne s'efface d'elle.
    if (writtenNumber !== null && (amount === null || (rewrittenFrom !== null && parseNumber(writtenNumber) !== amount))) {
      return refuse('quantity', texts.lineDisagrees(writtenNumber))
    }
    setWrong(null)
    // Sans unité, une quantité compte des pièces (« 3 œufs ») : l'API attend alors `null`.
    const lineUnit = trimmedOrNull(unit)
    // Le ticket montre la ligne écrite : laissée telle quelle, elle suit la quantité corrigée au lieu de la contredire.
    const written = line !== null && lineText === line.text ? rewrittenLine(line, { quantity: amount, unit: lineUnit }) : lineText
    onSave({ id, text: written, quantity: amount, unit: lineUnit, counted, food_id: food?.id ?? null })
  }
  const foodLabel =
    food?.id !== line?.food?.id ? texts.food.chosen : line?.state === 'to_confirm' ? texts.food.proposed : texts.food.recognized
  const pick = (chosen: FoodReference) => {
    setFood(chosen)
    setSearching(false)
    // Le bouton choisi part avec la recherche : sans cela, le focus tomberait en haut de la page.
    changeFoodButton.current?.focus()
  }

  return (
    <EditForm
      label={line === null ? texts.addIngredient : texts.line(line.text)}
      busy={busy}
      onSave={save}
      onCancel={onCancel}
      onRemove={onRemove}
    >
      <Field
        ref={textField}
        label={texts.lineLabel}
        autoComplete="off"
        maxLength={LINE_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        erreur={wrong?.field === 'text' ? wrong.message : undefined}
      />
      <div className="flex flex-wrap gap-2">
        <Field
          ref={quantityField}
          label={texts.quantity}
          autoComplete="off"
          inputMode="decimal"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
          erreur={wrong?.field === 'quantity' ? wrong.message : undefined}
          className="w-44"
        />
        <Field
          label={texts.unit}
          autoComplete="off"
          maxLength={UNIT_MAX}
          value={unit}
          onChange={(event) => setUnit(event.target.value)}
          className="w-44"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="break-words">
          {foodLabel} <strong>{food?.name ?? texts.noFood}</strong>
        </p>
        <Button
          ref={changeFoodButton}
          variant={searching ? 'jaune' : 'blanc'}
          size="petit"
          aria-expanded={searching}
          onClick={() => setSearching(!searching)}
        >
          {texts.changeFood}
        </Button>
      </div>
      {searching && <FoodSearch busy={busy} focusOnOpen onPick={pick} />}
      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-5" checked={!counted} onChange={(event) => setCounted(!event.target.checked)} />
        {texts.notCounted}
      </label>
    </EditForm>
  )
}

type Nature = NonNullable<StepEdit['nature']> | 'unknown'
type Appliance = NonNullable<StepEdit['appliance_type']>
type ApplianceChoice = Appliance | 'none'

const APPLIANCES = (Object.keys(recipeSheet.appliance) as Appliance[]).map((appliance) => ({
  value: appliance,
  text: recipeSheet.appliance[appliance],
}))

/** Une étape, ou une neuve (`step` nulle) : le geste, sa durée, sa nature, l'appareil et, au four, sa température. */
export function StepForm({
  step,
  rank,
  busy,
  onSave,
  onCancel,
  onRemove,
}: Editing<StepEdit> & { step: DraftStep | null; rank: number; onRemove?: () => void }) {
  const fieldId = useId()
  const [id] = useState(() => step?.id ?? crypto.randomUUID())
  const [text, setText] = useState(step?.text ?? '')
  const [minutes, setMinutes] = useState(shown(step?.minutes ?? null))
  const [nature, setNature] = useState<Nature>(step?.nature ?? 'unknown')
  const [appliance, setAppliance] = useState<ApplianceChoice>(step?.appliance_type ?? 'none')
  const [temperature, setTemperature] = useState(shown(step?.temperature_c ?? null))
  const [wrong, setWrong] = useState<'text' | 'minutes' | 'temperature' | null>(null)
  const textField = useRef<HTMLTextAreaElement>(null)
  const minutesField = useRef<HTMLInputElement>(null)
  const temperatureField = useRef<HTMLInputElement>(null)

  const save = () => {
    const gesture = trimmedOrNull(text)
    const duration = optionalNumber(minutes, MINUTES)
    // La température ne dit rien hors du four : elle part nulle.
    const degrees = appliance === 'four' ? optionalNumber(temperature, TEMPERATURE) : null
    if (gesture === null) {
      setWrong('text')
      return textField.current?.focus()
    }
    if (duration === undefined) {
      setWrong('minutes')
      return minutesField.current?.focus()
    }
    if (degrees === undefined) {
      setWrong('temperature')
      return temperatureField.current?.focus()
    }
    setWrong(null)
    onSave({
      id,
      text: gesture,
      minutes: duration,
      nature: nature === 'unknown' ? null : nature,
      appliance_type: appliance === 'none' ? null : appliance,
      temperature_c: degrees,
    })
  }

  return (
    <EditForm label={step === null ? texts.addStep : texts.step(rank)} busy={busy} onSave={save} onCancel={onCancel} onRemove={onRemove}>
      <div className="champ" data-erreur={wrong === 'text' ? '' : undefined}>
        <label htmlFor={fieldId}>{texts.stepLabel}</label>
        <textarea
          ref={textField}
          id={fieldId}
          rows={3}
          maxLength={STEP_MAX}
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-invalid={wrong === 'text' ? true : undefined}
          aria-describedby={wrong === 'text' ? `${fieldId}-erreur` : undefined}
        />
        {wrong === 'text' && (
          <small id={`${fieldId}-erreur`} role="alert">
            {texts.write.step}
          </small>
        )}
      </div>
      <Field
        ref={minutesField}
        label={texts.minutes}
        autoComplete="off"
        inputMode="numeric"
        value={minutes}
        onChange={(event) => setMinutes(event.target.value)}
        erreur={wrong === 'minutes' ? draftQuestions.bounds.minutes : undefined}
        className="w-60"
      />
      <Choices<Nature>
        legend={texts.nature}
        name={`${fieldId}-nature`}
        value={nature}
        onChange={setNature}
        options={[
          { value: 'hands', text: recipeSheet.nature.hands },
          { value: 'watch', text: recipeSheet.nature.watch },
          { value: 'alone', text: recipeSheet.nature.alone },
          { value: 'unknown', text: texts.unknownNature },
        ]}
      />
      <Choices<ApplianceChoice>
        legend={texts.appliance}
        name={`${fieldId}-appareil`}
        value={appliance}
        onChange={setAppliance}
        options={[{ value: 'none', text: texts.noAppliance }, ...APPLIANCES]}
        wrap
      />
      {appliance === 'four' && (
        <Field
          ref={temperatureField}
          label={texts.temperature}
          autoComplete="off"
          inputMode="numeric"
          value={temperature}
          onChange={(event) => setTemperature(event.target.value)}
          erreur={wrong === 'temperature' ? texts.temperatureBounds : undefined}
          className="w-60"
        />
      )}
    </EditForm>
  )
}
