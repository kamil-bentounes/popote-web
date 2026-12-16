import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, type Ref } from 'react'
import { autreMembre, foyerOptions } from '../../api/ressources/foyer'
import { goalPreviewOptions, myGoalsOptions, type MyGoals, type PerMeal } from '../../api/ressources/goals'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { composants } from '../../textes/composants'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Confetti } from '../../ui/Confetti'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Slider } from '../../ui/Slider'
import { Stamp } from '../../ui/Stamp'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { HelpCard, HelpWords, ProposalActions, type HelpStep } from './GoalHelp'
import { useGoalChange, type GoalChangeStep, type GoalValues } from './useGoalChange'

const texts = settings.goals

/** Avant tout objectif enregistré, les poignées partent de là (§ 5), grisées tant que personne n'y a touché. */
const FIRST_VALUES: GoalValues = { energy: 2000, protein: 100 }
/** Le temps qu'une poignée se pose avant de demander à l'API la part d'un repas : un glissé n'en demande qu'une. */
const PREVIEW_DELAY_MS = 250

const CHIP = 'bouton bouton--blanc bouton--petit'

/**
 * « Mes objectifs » (spec § 5) : l'énergie et les protéines par jour, deux poignées aux bornes de l'API, la part d'un repas qu'elle
 * calcule, et « Enregistrer », qui demande avant d'écrire. Rien ne change avant la réponse de l'API.
 */
export function GoalsScreen({ inHousehold }: { inHousehold: boolean }) {
  const { data: goals } = useSuspenseQuery(myGoalsOptions)
  const { data: household } = useQuery({ ...foyerOptions, enabled: inHousehold })
  const other = household && autreMembre(household)
  const change = useGoalChange(goals)
  const latest = goals.latest && { energy: goals.latest.energy_kcal, protein: goals.latest.protein_g }
  const [values, setValues] = useState<GoalValues>(latest ?? FIRST_VALUES)
  const [touched, setTouched] = useState(false)
  const [confetti, setConfetti] = useState({ count: 0, origin: { x: 0, y: 0 } })
  const heading = useRef<HTMLHeadingElement>(null)
  const column = useRef<HTMLDivElement>(null)
  const save = useRef<HTMLDivElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const yesButton = useRef<HTMLButtonElement>(null)
  const helpChip = useRef<HTMLButtonElement>(null)
  const energyHandle = useRef<HTMLInputElement>(null)
  const proteinHandle = useRef<HTMLInputElement>(null)
  const energyField = useRef<HTMLInputElement>(null)
  const proteinField = useRef<HTMLInputElement>(null)
  const [refusedFields, setRefusedFields] = useState({ energy: false, protein: false })
  // Remonter les champs efface une saisie refusée, même quand la valeur posée est celle d'avant (« Je prends », « Comme avant »).
  const [fieldsRevision, setFieldsRevision] = useState(0)
  const [help, setHelp] = useState<HelpStep | null>(null)
  // Fermer l'aide retire la carte qui avait le focus : il va à « Enregistrer » après « Je prends », à la pastille sinon.
  const focusAfterHelp = useRef<'save' | 'help' | null>(null)

  const { step } = change
  const refusedGoal = step?.name === 'out-of-bounds' ? step.goal : null
  // La question paraît en haut, loin d'« Enregistrer » : le focus va à « Oui ». « Oui » disparaît avec elle : le focus va au titre
  // après « Réglé ! », à la poignée que le serveur a refusée.
  useEffect(() => {
    if (step?.name === 'asking') yesButton.current?.focus()
    if (step?.name === 'done') heading.current?.focus()
  }, [step?.name])
  useEffect(() => {
    if (refusedGoal !== null) (refusedGoal === 'energy_kcal' ? energyHandle : proteinHandle).current?.focus()
  }, [refusedGoal])
  useEffect(() => {
    if (help !== null || focusAfterHelp.current === null) return
    const target = focusAfterHelp.current === 'save' ? saveButton : helpChip
    target.current?.focus()
    focusAfterHelp.current = null
  }, [help])

  const choose = (next: GoalValues) => {
    change.dismiss()
    setTouched(true)
    setValues(next)
  }
  const celebrate = () => {
    const from = save.current?.getBoundingClientRect()
    const within = column.current?.getBoundingClientRect()
    if (!from || !within) return
    setConfetti(({ count }) => ({ count: count + 1, origin: { x: from.left - within.left + from.width / 2, y: from.top - within.top + from.height / 2 } }))
  }
  const resetFields = (next: GoalValues) => {
    setValues(next)
    setFieldsRevision((revision) => revision + 1)
  }
  const saveOrShowRefused = () => {
    if (refusedFields.energy) energyField.current?.focus()
    else if (refusedFields.protein) proteinField.current?.focus()
    else change.ask(values)
  }
  const closeHelp = (focus: 'save' | 'help') => {
    focusAfterHelp.current = focus
    setHelp(null)
  }
  const { energy_kcal: energyBounds, protein_g: proteinBounds } = goals.bounds

  return (
    <Screen className={SUBJECT_SCREEN}>
      <div ref={column} className="relative flex flex-col gap-4">
        <h1 ref={heading} tabIndex={-1} className="titre text-titre-m">
          {settings.cards.goals}
        </h1>
        <div className="flex items-start gap-2">
          <Pot etat={step?.name === 'done' ? 'joie' : step?.name === 'failed' ? 'inquiet' : 'repos'} className="size-21 shrink-0" />
          {help ? (
            <div className="bulle min-w-0 flex-auto text-texte">
              <output data-testid="bulle-objectifs" className="block">
                <HelpWords step={help} />
              </output>
              {help.name === 'proposal' && (
                <ProposalActions
                  onTake={() => {
                    choose({ energy: help.suggestion.energy, protein: help.suggestion.protein })
                    setFieldsRevision((revision) => revision + 1)
                    closeHelp('save')
                  }}
                  onDecline={() => closeHelp('help')}
                />
              )}
            </div>
          ) : (
            <GoalsBubble
              goals={goals}
              step={step}
              change={change}
              yesButton={yesButton}
              onNo={() => {
                change.dismiss()
                saveButton.current?.focus()
              }}
            />
          )}
        </div>
        <Slider
          key={`energy-${fieldsRevision}`}
          name={texts.energy.name}
          hint={texts.perDay}
          unit={texts.energy.unit}
          spokenUnit={texts.energy.spokenUnit}
          value={values.energy}
          {...energyBounds}
          outOfRangeMessage={texts.energy.between(energyBounds.min, energyBounds.max)}
          error={refusedGoal === 'energy_kcal' ? texts.energy.between(energyBounds.min, energyBounds.max) : undefined}
          tone={latest || touched ? 'tomate' : 'gris'}
          onChange={(energy) => choose({ ...values, energy })}
          onRefusedChange={(energy) => setRefusedFields((refused) => ({ ...refused, energy }))}
          ref={energyHandle}
          fieldRef={energyField}
        />
        <Slider
          key={`protein-${fieldsRevision}`}
          name={texts.protein.name}
          hint={texts.perDay}
          unit={texts.protein.unit}
          spokenUnit={texts.protein.spokenUnit}
          value={values.protein}
          {...proteinBounds}
          outOfRangeMessage={texts.protein.between(proteinBounds.min, proteinBounds.max)}
          error={refusedGoal === 'protein_g' ? texts.protein.between(proteinBounds.min, proteinBounds.max) : undefined}
          tone={latest || touched ? 'ciel' : 'gris'}
          onChange={(protein) => choose({ ...values, protein })}
          onRefusedChange={(protein) => setRefusedFields((refused) => ({ ...refused, protein }))}
          ref={proteinHandle}
          fieldRef={proteinField}
        />
        <MealLine goals={goals} values={values} untouched={!latest && !touched} />
        {help ? (
          <HelpCard step={help} bounds={goals.bounds} onStep={setHelp} />
        ) : (
          <>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                className={CHIP}
                onClick={() => {
                  change.dismiss()
                  resetFields(latest ?? FIRST_VALUES)
                  // Sans objectif enregistré, « comme avant » est le départ grisé.
                  setTouched(false)
                }}
              >
                {texts.asBefore}
              </button>
              <button
                ref={helpChip}
                type="button"
                className={CHIP}
                onClick={() => {
                  change.dismiss()
                  setHelp({ name: 'aim' })
                }}
              >
                {texts.helpMe}
              </button>
              {other && (
                <Link to="/reglages/objectifs/$memberId" params={{ memberId: other.id }} className={CHIP}>
                  {texts.seeOther(other.first_name ?? settings.unnamed)}
                </Link>
              )}
              <Link to="/reglages/objectifs/ce-que-je-mange" className={CHIP}>
                {settings.food.open}
              </Link>
            </div>
            <div ref={save} className="relative">
              <Button ref={saveButton} className="w-full" onClick={saveOrShowRefused}>
                {texts.save}
              </Button>
              {step?.name === 'done' && (
                <Stamp className="absolute -top-3 right-3" onArrive={celebrate}>
                  {texts.done.stamp}
                </Stamp>
              )}
            </div>
          </>
        )}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
    </Screen>
  )
}

/**
 * Ce que dit la marmite : l'invitation, la question d'« Enregistrer » et ses deux réponses, puis « Réglé ! ». Le texte est dans une région
 * `status` montée avec l'écran, pour que chaque changement s'annonce.
 */
function GoalsBubble({
  goals,
  step,
  change,
  yesButton,
  onNo,
}: {
  goals: MyGoals
  step: GoalChangeStep | null
  change: ReturnType<typeof useGoalChange>
  yesButton: Ref<HTMLButtonElement>
  onNo: () => void
}) {
  const asking = step !== null && (step.name === 'asking' || step.name === 'sending' || step.name === 'pending' || step.name === 'failed')
  return (
    <div className="bulle min-w-0 flex-auto text-texte">
      <output data-testid="bulle-objectifs" className="block">
        {asking ? (
          <>
            <strong>{texts.confirm.question(step.values.energy, step.values.protein, goals.first_time)}</strong>
            {!goals.first_time && <span className="block">{` ${texts.confirm.after}`}</span>}
          </>
        ) : step?.name === 'done' ? (
          <strong>{texts.done.bubble}</strong>
        ) : (
          <>
            <strong className="block">{texts.bubble.strong}</strong> {texts.bubble.after}
          </>
        )}
      </output>
      {step?.name === 'failed' && (
        <span role="alert" className="mt-1 block text-erreur">
          {phraseDErreur(step.error).phrase}
        </span>
      )}
      {asking && (
        <span className="mt-2.5 flex gap-2.5">
          <Button ref={yesButton} variant="principal" size="petit" className="flex-1" busy={step.name === 'sending' || step.name === 'pending'} onClick={change.confirm}>
            {texts.confirm.yes}
          </Button>
          {step.name === 'pending' ? (
            <Button variant="blanc" size="petit" className="flex-1" onClick={change.withdraw}>
              {composants.annuler}
            </Button>
          ) : (
            <Button variant="blanc" size="petit" className="flex-1" pause={step.name === 'sending'} onClick={onNo}>
              {texts.confirm.no}
            </Button>
          )}
        </span>
      )}
      <output className="block text-note">{step?.name === 'pending' ? composants.enAttente : ''}</output>
    </div>
  )
}

/**
 * La part d'un repas : celle des valeurs enregistrées vient de la lecture des objectifs ; pour d'autres, l'API la calcule, une fois la
 * poignée posée. Pendant le calcul, la part précédente reste.
 */
function MealLine({ goals, values, untouched }: { goals: MyGoals; values: GoalValues; untouched: boolean }) {
  const settled = useSettled(values, PREVIEW_DELAY_MS)
  const saved = goals.latest !== null && goals.latest.energy_kcal === values.energy && goals.latest.protein_g === values.protein
  const preview = useQuery({
    ...goalPreviewOptions(settled.energy, settled.protein),
    // La part des valeurs posées seulement : pendant le glissé, `settled` est encore l'ancienne paire.
    enabled: !untouched && !saved && settled === values,
    placeholderData: (previous) => previous ?? (goals.per_meal ? { per_meal: goals.per_meal } : undefined),
  })
  const perMeal: PerMeal | null | undefined = saved ? goals.per_meal : preview.data?.per_meal
  return (
    <p data-testid="repas-objectifs" className="min-h-6 text-center text-note">
      {untouched ? (
        texts.notSet
      ) : perMeal ? (
        <>
          {texts.perMeal.before}
          <strong>{texts.perMeal.energy(perMeal.energy_kcal)}</strong>
          {texts.perMeal.and}
          <strong>{texts.perMeal.protein(perMeal.protein_g)}</strong>
          {texts.perMeal.after}
        </>
      ) : null}
    </p>
  )
}

/** La valeur, une fois qu'elle n'a plus changé depuis `delay` millisecondes. */
function useSettled<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}
