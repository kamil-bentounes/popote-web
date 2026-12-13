import { useQuery } from '@tanstack/react-query'
import { useId, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { foodReferencesOptions, FOOD_SEARCH_MIN } from '../api/ressources/food-references'
import type { DraftAnswer, DraftQuestion, ReadyDraft } from '../api/ressources/recipe-drafts'
import { phraseDErreur } from '../etats/phrase-erreur'
import { draftQuestions as texts, type Said } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { formatDuration, formatQuantity } from './format'

type Answer = (answer: DraftAnswer) => void

interface Choice {
  label: string
  answer: DraftAnswer
}

/** Un nombre tapé, borné comme l'API le borne ; `low` est exclu quand l'API l'exclut (un poids, une quantité). */
interface NumberEntry {
  label: string
  bounds: string
  low: number
  lowExcluded: boolean
  high: number
  whole: boolean
  answer: (value: number) => DraftAnswer
}

const SERVINGS: NumberEntry = {
  label: texts.servingsLabel,
  bounds: texts.bounds.servings,
  low: 1,
  lowExcluded: false,
  high: 20,
  whole: true,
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
const MINUTES: NumberEntry = {
  label: texts.minutesLabel,
  bounds: texts.bounds.minutes,
  low: 1,
  lowExcluded: false,
  high: 2880,
  whole: true,
  answer: (minutes) => ({ kind: 'minutes', minutes }),
}

/** « 1,5 » comme « 1.5 » ; un champ vide ou qui n'est pas un nombre ne l'est pas. */
function parseNumber(text: string): number {
  const trimmed = text.trim()
  return trimmed === '' ? Number.NaN : Number(trimmed.replace(',', '.'))
}

const fits = (value: number, entry: Pick<NumberEntry, 'low' | 'lowExcluded' | 'high' | 'whole'>) =>
  Number.isFinite(value) &&
  (entry.lowExcluded ? value > entry.low : value >= entry.low) &&
  value <= entry.high &&
  (!entry.whole || Number.isInteger(value))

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
        said: texts.servings,
        choices: question.choices.map((value) => ({
          label: String(value),
          answer: SERVINGS.answer(value),
        })),
        other: SERVINGS,
      }
    case 'confirm_food':
      return {
        said: texts.confirmFood(line(question.ingredient_id)),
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
          { label: texts.notCounted, answer: { kind: 'not_counted' } },
        ],
        other: 'quantity',
      }
    case 'duration':
      return {
        said: texts.duration(step(question.step_id)),
        choices: question.choices.map((value) => ({
          label: formatDuration(value),
          answer: MINUTES.answer(value),
        })),
        other: MINUTES,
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
  // Sans pastille, le champ est la seule réponse : il est ouvert d'emblée.
  const [open, setOpen] = useState(choices.length === 0)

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
      {open && other === 'food' && <FoodSearch busy={busy} onAnswer={onAnswer} />}
      {open && other === 'quantity' && <QuantityForm busy={busy} onAnswer={onAnswer} />}
      {open && other !== null && typeof other === 'object' && <NumberForm entry={other} busy={busy} onAnswer={onAnswer} />}
    </section>
  )
}

function AnswerForm({ busy, onSubmit, children }: { busy: boolean; onSubmit: () => void; children: ReactNode }) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }
  return (
    <form noValidate onSubmit={submit} className="flex flex-wrap items-end gap-2">
      {children}
      <Button type="submit" size="petit" busy={busy}>
        {texts.answer}
      </Button>
    </form>
  )
}

function NumberForm({ entry, busy, onAnswer }: { entry: NumberEntry; busy: boolean; onAnswer: Answer }) {
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = () => {
    const value = parseNumber(text)
    if (!fits(value, entry)) return setWrong(true)
    setWrong(false)
    onAnswer(entry.answer(value))
  }
  return (
    <AnswerForm busy={busy} onSubmit={submit}>
      <Field
        label={entry.label}
        autoComplete="off"
        inputMode={entry.whole ? 'numeric' : 'decimal'}
        value={text}
        onChange={(event) => setText(event.target.value)}
        erreur={wrong ? entry.bounds : undefined}
        className="w-48"
      />
    </AnswerForm>
  )
}

const QUANTITY = { low: 0, lowExcluded: true, high: 100_000, whole: false }
const UNIT_MAX = 30

function QuantityForm({ busy, onAnswer }: { busy: boolean; onAnswer: Answer }) {
  const [quantity, setQuantity] = useState('')
  const [unit, setUnit] = useState('')
  const [wrong, setWrong] = useState(false)
  const submit = () => {
    const value = parseNumber(quantity)
    if (!fits(value, QUANTITY)) return setWrong(true)
    setWrong(false)
    const written = unit.trim()
    // Sans unité, une quantité compte des pièces (« 3 œufs ») : l'API attend alors `null`.
    onAnswer({
      kind: 'quantity',
      quantity: value,
      unit: written === '' ? null : written,
    })
  }
  return (
    <AnswerForm busy={busy} onSubmit={submit}>
      <Field
        label={texts.quantityLabel}
        autoComplete="off"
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

function FoodSearch({ busy, onAnswer }: { busy: boolean; onAnswer: Answer }) {
  const [search, setSearch] = useState('')
  const asked = search.trim()
  const { data, error } = useQuery(foodReferencesOptions(asked))
  const found = asked.length >= FOOD_SEARCH_MIN ? data?.items : undefined
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={texts.searchLabel}
        type="search"
        autoComplete="off"
        maxLength={80}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {error !== null && <p role="alert">{phraseDErreur(error).phrase}</p>}
      {found?.length === 0 && <output>{texts.noFood}</output>}
      {found !== undefined && found.length > 0 && (
        <ul aria-label={texts.searchLabel} className="flex flex-wrap gap-2">
          {found.map((food) => (
            <li key={food.id}>
              <Button variant="blanc" size="petit" pause={busy} onClick={() => onAnswer({ kind: 'food', food_id: food.id })}>
                {food.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
