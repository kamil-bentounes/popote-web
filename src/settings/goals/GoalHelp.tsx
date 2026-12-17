import { useEffect, useId, useRef, useState, type FormEvent, type Ref } from 'react'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { useFocusFirstInvalid } from '../../ui/useFocusFirstInvalid'
import { suggestGoals, WEIGHT, type Activity, type Aim, type Suggestion } from './suggestion'
import type { MyGoals } from '../../api/ressources/goals'

const texts = settings.goals.help

/**
 * Où en est « Aide-moi à choisir » (spec § 5.1). Les réponses ne vivent que dans cet état : rien ne les garde ni ne les envoie, et elles
 * sont oubliées quand on quitte l'écran.
 */
export type HelpStep =
  | { name: 'aim' }
  | { name: 'activity'; aim: Aim }
  | { name: 'weight'; aim: Aim; activity: Activity }
  | { name: 'proposal'; suggestion: Suggestion }

const AIMS: readonly Aim[] = ['keep', 'lose', 'muscle']
const ACTIVITIES: readonly Activity[] = ['low', 'some', 'high']

/** La question en cours, sous les jauges : un choix qui mène à la suivante, puis le poids, qui mène à la proposition. */
export function HelpCard({ step, bounds, onStep }: { step: HelpStep; bounds: MyGoals['bounds']; onStep: (next: HelpStep) => void }) {
  if (step.name === 'aim') {
    return <Choices key="aim" question={texts.aim.question} answers={AIMS.map((aim) => ({ label: texts.aim[aim], pick: () => onStep({ name: 'activity', aim }) }))} />
  }
  if (step.name === 'activity') {
    return (
      <Choices
        key="activity"
        question={texts.activity.question}
        answers={ACTIVITIES.map((activity) => ({ label: texts.activity[activity], pick: () => onStep({ name: 'weight', aim: step.aim, activity }) }))}
      />
    )
  }
  if (step.name === 'weight') {
    return <WeightCounter onPropose={(weight) => onStep({ name: 'proposal', suggestion: suggestGoals({ aim: step.aim, activity: step.activity, weight }, bounds) })} />
  }
  return null
}

/** Chaque question arrive à la place de la précédente, qui portait le focus : il passe au groupe, qui dit sa question. */
function useFocusOnArrival<T extends HTMLElement>(): Ref<T> {
  const element = useRef<T>(null)
  useEffect(() => element.current?.focus(), [])
  return element
}

function Choices({ question, answers }: { question: string; answers: { label: string; pick: () => void }[] }) {
  const group = useFocusOnArrival<HTMLFieldSetElement>()
  return (
    <fieldset ref={group} tabIndex={-1} className="bloc p-4">
      <legend className="titre float-left mb-3 w-full font-semibold">{question}</legend>
      <div className="clear-both flex flex-wrap gap-2.5">
        {answers.map(({ label, pick }) => (
          <Button key={label} variant="blanc" size="petit" onClick={pick}>
            {label}
          </Button>
        ))}
      </div>
    </fieldset>
  )
}

const clampWeight = (weight: number) => Math.min(Math.max(weight, WEIGHT.min), WEIGHT.max)

/** Le poids tapé, au kilo près : « 70,5 » est un poids « à peu près » comme un autre, pas une erreur. `NaN` si ce n'est pas un nombre. */
function readWeight(typed: string) {
  const number = typed.replace(/\s/g, '').replace(',', '.')
  return /^\d+(?:\.\d+)?$/.test(number) ? Math.round(Number(number)) : Number.NaN
}

/**
 * Le compteur du poids, de 35 à 200 kg, au kilo : les deux boutons s'arrêtent aux bornes ; une valeur tapée hors bornes est refusée et
 * dite.
 */
function WeightCounter({ onPropose }: { onPropose: (weight: number) => void }) {
  const id = useId()
  const group = useFocusOnArrival<HTMLFieldSetElement>()
  const [typed, setTyped] = useState(String(WEIGHT.start))
  const [refused, setRefused] = useState(false)
  const { form, refused: focusRefused } = useFocusFirstInvalid<HTMLFormElement>()
  const weight = readWeight(typed)
  const valid = weight >= WEIGHT.min && weight <= WEIGHT.max

  const step = (delta: number) => {
    setTyped(String(clampWeight((valid ? weight : WEIGHT.start) + delta)))
    setRefused(false)
  }
  const propose = (event: FormEvent) => {
    event.preventDefault()
    if (valid) {
      onPropose(weight)
      return
    }
    setRefused(true)
    focusRefused()
  }

  return (
    <form ref={form} onSubmit={propose} noValidate>
      <fieldset ref={group} tabIndex={-1} className="bloc p-4">
        <legend id={`${id}-question`} className="titre float-left mb-3 w-full font-semibold">
          {texts.weight.question}
        </legend>
        <div className="clear-both flex flex-col gap-3">
          <div className="flex items-center justify-center gap-4">
            <Button variant="blanc" size="petit" aria-label={texts.weight.less} pause={valid && weight <= WEIGHT.min} onClick={() => step(-1)}>
              <span aria-hidden="true">−</span>
            </Button>
            <span className="titre flex items-baseline gap-1.5 text-titre-l">
              <input
                value={typed}
                inputMode="numeric"
                autoComplete="off"
                aria-labelledby={`${id}-question ${id}-unit`}
                aria-invalid={refused}
                aria-describedby={refused ? `${id}-message` : undefined}
                className="w-[3.2ch] bg-transparent text-right"
                onChange={(event) => {
                  setTyped(event.target.value)
                  setRefused(false)
                }}
              />
              <span id={`${id}-unit`}>{texts.weight.unit}</span>
            </span>
            <Button variant="blanc" size="petit" aria-label={texts.weight.more} pause={valid && weight >= WEIGHT.max} onClick={() => step(1)}>
              <span aria-hidden="true">+</span>
            </Button>
          </div>
          {refused && (
            <p id={`${id}-message`} role="alert" className="text-center text-erreur">
              {texts.weight.between(WEIGHT.min, WEIGHT.max)}
            </p>
          )}
          <Button type="submit">{texts.weight.propose}</Button>
        </div>
      </fieldset>
    </form>
  )
}

/** Ce que dit la marmite pendant l'aide : l'invitation, puis la proposition et les bornes qu'elle a touchées. */
export function HelpWords({ step }: { step: HelpStep }) {
  if (step.name !== 'proposal') {
    return (
      <>
        <strong className="block">{texts.bubble.strong}</strong> {texts.bubble.after}
      </>
    )
  }
  const { energy, protein, limits } = step.suggestion
  return (
    <>
      <strong className="block">{texts.proposal.strong(energy, protein)}</strong> {texts.proposal.after}
      {limits.map((limit) => (
        <strong key={limit} className="block">{` ${texts.proposal[limit]}`}</strong>
      ))}
    </>
  )
}

/**
 * « Je prends » et « Je règle moi-même », sous la proposition ; « Je prends » a le focus. Dans une bulle étroite, chacun garde ses mots sur
 * une ligne et le second passe sous le premier.
 */
export function ProposalActions({ onTake, onDecline }: { onTake: () => void; onDecline: () => void }) {
  const take = useFocusOnArrival<HTMLButtonElement>()
  return (
    <span className="mt-2.5 flex flex-wrap gap-2.5">
      <Button ref={take} size="petit" className="flex-auto whitespace-nowrap" onClick={onTake}>
        {texts.proposal.take}
      </Button>
      <Button variant="blanc" size="petit" className="flex-auto whitespace-nowrap" onClick={onDecline}>
        {texts.proposal.myself}
      </Button>
    </span>
  )
}
