import { useId, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { UNIT_MAX, type DraftAnswer, type DraftQuestion, type ReadyDraft } from '../api/ressources/recipe-drafts'
import { draftQuestions as texts, type Said } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { useFocusFirstInvalid } from '../ui/useFocusFirstInvalid'
import { FoodSearch } from './FoodSearch'
import { formatDuration, formatQuantity } from './format'
import { fits, MINUTES, parseNumber, QUANTITY, SERVINGS, type NumberBounds } from './numbers'

type Answer = (answer: DraftAnswer) => void

interface Choice {
  label: string
  answer: DraftAnswer
}

/** Un nombre tapé, borné comme l'API le borne. */
interface NumberEntry extends NumberBounds {
  label: string
  bounds: string
  answer: (value: number) => DraftAnswer
}

const SERVINGS_ENTRY: NumberEntry = {
  ...SERVINGS,
  label: texts.servingsLabel,
  bounds: texts.bounds.servings,
  answer: (servings) => ({ kind: 'servings', servings }),
}
const GRAMS: NumberEntry = {
  label: texts.gramsLabel,
  bounds: texts.bounds.grams,
  low: 0,
  lowExcluded: true,
  high: 5000,
  whole: false,
  answer: (grams) => ({ kind: 'grams', grams }),
}
const MINUTES_ENTRY: NumberEntry = {
  ...MINUTES,
  label: texts.minutesLabel,
  bounds: texts.bounds.minutes,
  answer: (minutes) => ({ kind: 'minutes', minutes }),
}

const grams = (choices: number[]): Choice[] =>
  choices.map((value) => ({
    label: formatQuantity(value, 'g'),
    answer: GRAMS.answer(value),
  }))

/** Ce que Popote demande, et comment on lui répond : ses pastilles, puis « Autre » (un nombre, ou une recherche d'aliment). */
function shape(
  question: DraftQuestion,
  draft: ReadyDraft,
): {
  said: Said
  choices: Choice[]
  other: 'food' | NumberEntry | 'quantity' | null
} {
  const line = (id: string) => draft.ingredients.find((ingredient) => ingredient.id === id)?.text ?? ''
  const step = (id: string) => draft.steps.find((candidate) => candidate.id === id)?.text ?? ''
  switch (question.kind) {
    case 'servings':
      return {
        said: draft.source === 'manual' ? texts.servingsToWrite : texts.servings,
        choices: question.choices.map((value) => ({
          label: String(value),
          answer: SERVINGS_ENTRY.answer(value),
        })),
        other: SERVINGS_ENTRY,
      }
    case 'confirm_food':
      return {
        said: (question.choices.length > 0 ? texts.confirmFood : texts.confirmFoodSearch)(line(question.ingredient_id)),
        choices: question.choices.map((food) => ({
          label: food.name,
          answer: { kind: 'food', food_id: food.id },
        })),
        other: 'food',
      }
    case 'container_weight':
      return {
        said: texts.containerWeight(question.container, question.food.name),
        choices: grams(question.choices),
        other: GRAMS,
      }
    case 'piece_weight':
      return {
        said: texts.pieceWeight(question.food.name),
        choices: [],
        other: GRAMS,
      }
    case 'measure_weight':
      return {
        said: texts.measureWeight(line(question.ingredient_id)),
        choices: [],
        other: GRAMS,
      }
    case 'quantity':
      return {
        said: texts.quantity(line(question.ingredient_id)),
        choices: [
          ...question.choices.map(({ quantity, unit }) => ({
            label: formatQuantity(quantity, unit),
            answer: { kind: 'quantity', quantity, unit } as const,
          })),
          {
            label: question.choices.some(({ unit }) => unit === 'g' || unit === null) ? texts.notCountedWeighed : texts.notCounted,
            answer: { kind: 'not_counted' },
          },
        ],
        other: 'quantity',
      }
    case 'duration':
      return {
        said: texts.duration(step(question.step_id)),
        choices: question.choices.map((value) => ({
          label: formatDuration(value),
          answer: MINUTES_ENTRY.answer(value),
        })),
        other: MINUTES_ENTRY,
      }
    case 'verify_step':
      // La corriger passe par la fiche (§ 8.4) : ici, on la garde telle quelle.
      return {
        said: texts.verifyStep(step(question.step_id), question.checks),
        choices: [{ label: texts.keepStep, answer: { kind: 'keep_step' } }],
        other: null,
      }
  }
}

/**
 * La question que Popote pose (spec § 8.3), la première de celles qui restent : une à la fois, dans l'ordre de l'API. Une pastille
 * répond d'un appui ; « Autre » ouvre un champ, ou une recherche dans les aliments. Ce qui vient de la recette est rendu comme du
 * texte.
 */
export function DraftQuestionCard({
  draft,
  question,
  busy,
  onAnswer,
  promptRef,
}: {
  draft: ReadyDraft
  question: DraftQuestion
  busy: boolean
  onAnswer: Answer
  promptRef: Ref<HTMLParagraphElement>
}) {
  const promptId = useId()
  const { said, choices, other } = shape(question, draft)
  // Sans pastille, le champ est la seule réponse : il est ouvert d'emblée, et le focus reste à la question qui l'annonce.
  const [open, setOpen] = useState(choices.length === 0)
  const focusOnOpen = choices.length > 0

  return (
    <section aria-labelledby={promptId} className="bloc flex flex-col gap-3 p-4">
      <p id={promptId} ref={promptRef} tabIndex={-1} className="break-words">
        <strong>{said.strong}</strong>
        {said.after}
      </p>
      {choices.length > 0 && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-seul">{texts.choices}</legend>
          {choices.map((choice, rank) => (
            <Button key={rank} variant="blanc" size="petit" pause={busy} onClick={() => onAnswer(choice.answer)}>
              {choice.label}
            </Button>
          ))}
          {other !== null && (
            <Button variant={open ? 'jaune' : 'blanc'} size="petit" aria-expanded={open} onClick={() => setOpen(!open)}>
              {texts.other}
            </Button>
          )}
        </fieldset>
      )}
      {open && other === 'food' && (
        <FoodSearch busy={busy} focusOnOpen={focusOnOpen} onPick={(food) => onAnswer({ kind: 'food', food_id: food.id })} />
      )}
      {open && other === 'quantity' && <QuantityForm busy={busy} focusOnOpen={focusOnOpen} onAnswer={onAnswer} />}
      {open && other !== null && typeof other === 'object' && (
        <NumberForm entry={other} busy={busy} focusOnOpen={focusOnOpen} onAnswer={onAnswer} />
      )}
    </section>
  )
}

/** `onSubmit` rend `false` quand la réponse est refusée : le champ en erreur reprend le focus. */
function AnswerForm({ busy, onSubmit, children }: { busy: boolean; onSubmit: () => boolean; children: ReactNode }) {
  const { form, refused } = useFocusFirstInvalid<HTMLFormElement>()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!onSubmit()) refused()
  }
  return (
    <form ref={form} noValidate onSubmit={submit} className="flex flex-wrap items-end gap-2">
      {children}
      <Button type="submit" size="petit" busy={busy}>
        {texts.answer}
      </Button>
    </form>
  )
}

function NumberForm({
  entry,
  busy,
  focusOnOpen,
  onAnswer,
}: {
  entry: NumberEntry
  busy: boolean
  focusOnOpen: boolean
  onAnswer: Answer
}) {
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = () => {
    const value = parseNumber(text)
    const accepted = fits(value, entry)
    setWrong(!accepted)
    if (accepted) onAnswer(entry.answer(value))
    return accepted
  }
  return (
    <AnswerForm busy={busy} onSubmit={submit}>
      <Field
        label={entry.label}
        autoComplete="off"
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- ouvert par « Autre », le champ est ce qu'on vient de demander
        autoFocus={focusOnOpen}
        inputMode={entry.whole ? 'numeric' : 'decimal'}
        value={text}
        onChange={(event) => setText(event.target.value)}
        erreur={wrong ? entry.bounds : undefined}
        className="w-48"
      />
    </AnswerForm>
  )
}

function QuantityForm({ busy, focusOnOpen, onAnswer }: { busy: boolean; focusOnOpen: boolean; onAnswer: Answer }) {
  const [quantity, setQuantity] = useState('')
  const [unit, setUnit] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = () => {
    const value = parseNumber(quantity)
    const accepted = fits(value, QUANTITY)
    setWrong(!accepted)
    if (!accepted) return false
    const written = unit.trim()
    // Sans unité, une quantité compte des pièces (« 3 œufs ») : l'API attend alors `null`.
    onAnswer({
      kind: 'quantity',
      quantity: value,
      unit: written === '' ? null : written,
    })
    return true
  }
  return (
    <AnswerForm busy={busy} onSubmit={submit}>
      <Field
        label={texts.quantityLabel}
        autoComplete="off"
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- ouvert par « Autre », le champ est ce qu'on vient de demander
        autoFocus={focusOnOpen}
        inputMode="decimal"
        value={quantity}
        onChange={(event) => setQuantity(event.target.value)}
        erreur={wrong ? texts.bounds.quantity : undefined}
        className="w-40"
      />
      <Field
        label={texts.unitLabel}
        autoComplete="off"
        maxLength={UNIT_MAX}
        value={unit}
        onChange={(event) => setUnit(event.target.value)}
        className="w-48"
      />
    </AnswerForm>
  )
}
