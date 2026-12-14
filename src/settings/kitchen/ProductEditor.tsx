import { useEffect, useRef, useState, type FormEvent } from 'react'
import { estRefus } from '../../api/erreurs'
import { StaleFood, type EditableFood } from '../../api/ressources/foods'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { useSaisieEnCours } from '../../pwa/saisie-en-cours'
import { composants } from '../../textes/composants'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { LinkButton } from '../../ui/LinkButton'
import { draftOf, isGram, readDraft, type DraftField } from './product'
import type { CorrectionOutcome, FoodWriter } from './useFoodWriter'

const textes = settings.kitchen.products

const NONE: ReadonlySet<DraftField> = new Set()

interface ProductEditorProps {
  food: EditableFood
  /** Le complément ne se retire pas : la feuille le dit sans rien envoyer. */
  isSupplement: boolean
  writer: FoodWriter
  outcome: CorrectionOutcome
  onRemoved: () => void
  onClose: () => void
}

/** La feuille d'un produit : ses valeurs à corriger, puis « Retirer ce produit », qui demande d'abord. */
export function ProductEditor({ food, isSupplement, writer, outcome, onRemoved, onClose }: ProductEditorProps) {
  const [draft, setDraft] = useState(() => draftOf(food))
  // Le produit à jour d'un `412` remplace ce qui était écrit : la personne regarde, puis recommence.
  const [draftVersion, setDraftVersion] = useState(food.version)
  if (food.version !== draftVersion) {
    setDraftVersion(food.version)
    setDraft(draftOf(food))
  }
  const [invalid, setInvalid] = useState(NONE)
  const [supplementRefused, setSupplementRefused] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const removeButton = useRef<HTMLButtonElement>(null)
  const keepButton = useRef<HTMLButtonElement>(null)
  const toggled = useRef(false)
  useSaisieEnCours(JSON.stringify(draft) !== JSON.stringify(draftOf(food)))

  useEffect(() => {
    if (toggled.current) (confirming ? keepButton : removeButton).current?.focus()
  }, [confirming])

  const failure = writer.failureOf(food.id)
  const nameTaken = estRefus(failure, 409, 'aliment_existe')
  const needsProtein = estRefus(failure, 422, 'complement_sans_proteines')
  const pending = writer.correcting ?? writer.removing
  const refusedField: DraftField | undefined = nameTaken ? 'name' : needsProtein ? 'protein' : undefined

  const edit = (field: DraftField) => (event: { target: { value: string } }) => {
    setDraft((current) => ({ ...current, [field]: event.target.value }))
    // Le refus de l'API vise ce champ : corrigé, il ne dit plus rien de ce qui est écrit.
    if (field === refusedField) writer.dismiss()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setSupplementRefused(false)
    const reading = readDraft(draft, food)
    setInvalid(reading.invalid ?? NONE)
    if (reading.change === undefined) return
    if (Object.keys(reading.change).length === 0) onClose()
    else writer.correct(food, reading.change, outcome)
  }

  const askRemoval = () => {
    writer.dismiss()
    if (isSupplement) {
      setSupplementRefused(true)
      return
    }
    toggled.current = true
    setConfirming(true)
  }

  const keep = () => {
    toggled.current = true
    setConfirming(false)
  }

  const fieldError = (field: DraftField) => (invalid.has(field) ? textes.invalid[field] : undefined)

  return (
    <div className="mt-4 flex flex-col gap-4">
      <form noValidate onSubmit={submit} className="flex flex-col gap-2">
        <Field
          label={textes.fields.name}
          autoComplete="off"
          value={draft.name}
          onChange={edit('name')}
          erreur={fieldError('name') ?? (nameTaken ? textes.nameTaken : undefined)}
        />
        <Field label={textes.fields.kcal} autoComplete="off" inputMode="decimal" value={draft.kcal} onChange={edit('kcal')} erreur={fieldError('kcal')} />
        <Field
          label={textes.fields.protein}
          autoComplete="off"
          inputMode="decimal"
          value={draft.protein}
          onChange={edit('protein')}
          erreur={fieldError('protein') ?? (needsProtein ? textes.needsProtein : undefined)}
        />
        <Field
          label={textes.fields.unit}
          autoComplete="off"
          aide={textes.fields.unitHelp}
          value={draft.unit}
          onChange={edit('unit')}
          erreur={fieldError('unit')}
        />
        {!isGram(draft.unit) && (
          <Field
            label={textes.fields.weight}
            autoComplete="off"
            inputMode="decimal"
            value={draft.weight}
            onChange={edit('weight')}
            erreur={fieldError('weight')}
          />
        )}
        {failure !== undefined && !nameTaken && !needsProtein && <Refusal error={failure} />}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" busy={writer.correcting === food.id} pause={pending !== undefined && writer.correcting !== food.id}>
            {textes.save}
          </Button>
          <LinkButton onClick={onClose}>{composants.annuler}</LinkButton>
        </div>
      </form>
      {supplementRefused && (
        <p role="alert" className="text-note text-erreur">
          <strong>{textes.isSupplement.strong}</strong> {textes.isSupplement.after}
        </p>
      )}
      {confirming ? (
        <div className="flex flex-col gap-2">
          <p className="text-texte">
            <strong>{textes.confirm.question(food.name)}</strong> {textes.confirm.after}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="danger"
              busy={writer.removing === food.id}
              pause={pending !== undefined && writer.removing !== food.id}
              onClick={() => writer.remove(food, onRemoved)}
            >
              {textes.confirm.yes}
            </Button>
            <Button ref={keepButton} variant="blanc" pause={pending !== undefined} onClick={keep}>
              {textes.confirm.keep}
            </Button>
          </div>
        </div>
      ) : (
        <Button ref={removeButton} variant="blanc" className="self-start" pause={pending !== undefined} onClick={askRemoval}>
          {textes.remove}
        </Button>
      )}
    </div>
  )
}

/** Un refus qui n'a pas de champ : le produit changé ou devenu le complément entre-temps le disent d'abord, en gras. */
function Refusal({ error }: { error: Error }) {
  const bold = error instanceof StaleFood ? textes.stale : estRefus(error, 409, 'produit_complement') ? textes.isSupplement : undefined
  return (
    <p role="alert" className="text-note text-erreur">
      {bold === undefined ? (
        phraseDErreur(error).phrase
      ) : (
        <>
          <strong>{bold.strong}</strong> {bold.after}
        </>
      )}
    </p>
  )
}
