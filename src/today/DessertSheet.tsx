import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type Ref } from 'react'
import { estRefus } from '../api/erreurs'
import { foodsOptions, type EditableFood } from '../api/ressources/foods'
import { dosageOptions, habitsOptions, type Habit } from '../api/ressources/habits'
import type { NewMealEntry, Today } from '../api/ressources/today'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { focusOnMount } from '../ui/focusOnMount'
import { canStep, dosedLines, isUsable, proposalOf, referenceOf, usualLines, valuesOf, type DessertLine } from './dessert'
import { Bubble, Dots, PopoteSheet } from './PopoteSheet'

const words = texts.dessert
const SHORTCUTS = 3

/**
 * La feuille « Quoi d'autre ? » de « + Dessert » (spec § 5.3) : la feuille de Popote, avec pour raccourcis les trois habitudes
 * utilisables les plus récentes. Une habitude choisie est dosée par l'API au reste du jour ; Popote au repos ne dose plus, et
 * l'habitude se note alors à ses quantités habituelles. Rouverte, la feuille repart du choix. Au clavier (§ 12), le focus suit ce
 * qui remplace le bouton touché : le premier « − » du dosage après un choix, la première habitude après « Autre dessert » ou un échec.
 */
export function DessertSheet({
  open,
  onClose,
  state,
  held,
  onAdd,
}: {
  open: boolean
  onClose: () => void
  state: Today
  /** Une écriture de la ligne est en cours : « Ajouter » attend. */
  held: boolean
  onAdd: (habitId: string, items: NewMealEntry['items']) => void
}) {
  const queryClient = useQueryClient()
  const [chosen, setChosen] = useState<Habit | null>(null)
  // Une habitude a été choisie depuis l'ouverture : les raccourcis qui reviennent prennent le focus ; à l'ouverture, il reste au champ.
  const [chosenOnce, setChosenOnce] = useState(false)
  const [openSeen, setOpenSeen] = useState(open)
  if (openSeen !== open) {
    setOpenSeen(open)
    if (open) {
      setChosen(null)
      setChosenOnce(false)
    }
  }
  const habits = useQuery({ ...habitsOptions, enabled: open, select: (all) => all.filter(isUsable).slice(0, SHORTCUTS) })
  const foods = useQuery({ ...foodsOptions, enabled: open })
  const dosage = useQuery({ ...dosageOptions(chosen?.id ?? ''), enabled: chosen !== null })

  const resting = estRefus(dosage.error, 409, 'popote_au_repos')
  const base = dosage.data ? dosedLines(dosage.data) : resting && chosen ? usualLines(chosen) : null
  // Un aliment absent des produits du foyer a été retiré depuis le dosage : l'habitude ne se note plus telle quelle.
  const missingFood = base !== null && foods.data !== undefined && base.some((line) => !foods.data.some((known) => known.id === line.foodId))
  const obsolete = estRefus(dosage.error, 409, 'habitude_obsolete') || estRefus(dosage.error, 404, 'habitude_introuvable') || missingFood
  const failed = chosen !== null && !dosage.isFetching && (obsolete || (dosage.isError && !resting) || foods.isError)

  useEffect(() => {
    if (obsolete) void queryClient.invalidateQueries({ queryKey: habitsOptions.queryKey })
  }, [obsolete, queryClient])

  function choose(habit: Habit) {
    setChosenOnce(true)
    if (habit.id === chosen?.id) void dosage.refetch()
    else setChosen(habit)
  }

  const offered = chosen === null || failed ? (habits.data ?? []) : []
  const proposal = dosage.data && proposalOf(dosage.data)
  return (
    <PopoteSheet
      open={open}
      onClose={onClose}
      heading={{ title: words.title, line: words.line }}
      shortcuts={
        offered.length === 0
          ? null
          : offered.map((habit, index) => (
              <Button key={habit.id} ref={chosenOnce && index === 0 ? focusOnMount : undefined} size="petit" variant="blanc" onClick={() => choose(habit)}>
                {habit.name}
              </Button>
            ))
      }
    >
      {chosen !== null && (
        <>
          <Bubble from="person" segments={[{ t: 'txt', v: chosen.name }]} />
          {failed ? (
            <Bubble from="popote">
              <StrongPhrase phrase={obsolete ? words.obsolete : words.failed} />
            </Bubble>
          ) : base === null || foods.data === undefined || dosage.isFetching ? (
            <Dots />
          ) : (
            <>
              {proposal && <Bubble from="popote" segments={proposal} />}
              <Bubble from="popote">
                <DosageBlock
                  key={dosage.dataUpdatedAt}
                  lines={base}
                  foods={foods.data}
                  state={state}
                  held={held}
                  onAdd={(lines) => onAdd(chosen.id, lines.map(({ foodId, quantity, unit }) => ({ type: 'food', food_id: foodId, quantity: { amount: quantity, unit } })))}
                  onOther={() => setChosen(null)}
                />
              </Bubble>
            </>
          )}
        </>
      )}
    </PopoteSheet>
  )
}

/**
 * Le bloc de dosage : une ligne par aliment (nom, valeur de référence, « − », quantité, « + »), le total du dessert et la journée,
 * recalculés à chaque pas ; au-delà de l'objectif, « Ta journée » passe en rouge, rien n'est interdit.
 */
function DosageBlock({
  lines: start,
  foods,
  state,
  held,
  onAdd,
  onOther,
}: {
  lines: DessertLine[]
  foods: EditableFood[]
  state: Today
  held: boolean
  onAdd: (lines: DessertLine[]) => void
  onOther: () => void
}) {
  const [lines, setLines] = useState(start)
  const foodOf = (line: DessertLine) => foods.find((known) => known.id === line.foodId)!
  const values = lines.map((line) => valuesOf(line, foodOf(line)))
  const kcal = values.reduce((sum, value) => sum + value.kcal, 0)
  const protein = values.reduce((sum, value) => sum + value.protein, 0)
  const { energy } = state.journey
  const step = (index: number, direction: 1 | -1) =>
    setLines((current) => current.map((line, at) => (at === index && canStep(line, direction) ? { ...line, quantity: line.quantity + direction * line.step } : line)))
  return (
    <div className="flex flex-col gap-2.5">
      <ul className="flex flex-col gap-2">
        {lines.map((line, index) => (
          <li key={line.foodId} data-dosage-line className="flex items-center gap-2">
            <span className="flex min-w-0 flex-auto flex-col">
              <span className="font-extrabold">{line.name}</span>
              <span className="text-note text-gris">{referenceOf(line, foodOf(line))}</span>
            </span>
            <Stepper
              ref={index === 0 ? focusOnMount : undefined}
              label={words.less(line.name)}
              mark={words.lessMark}
              allowed={canStep(line, -1)}
              onStep={() => step(index, -1)}
            />
            <strong className="min-w-14 text-center">{words.quantity(line.quantity, line.unit)}</strong>
            <Stepper label={words.more(line.name)} mark={words.moreMark} allowed={canStep(line, 1)} onStep={() => step(index, 1)} />
          </li>
        ))}
      </ul>
      <output aria-label={words.totals} className="block">
        <p>{words.total(kcal, protein)}</p>
        {state.journey.goals_set && energy.goal !== null && (
          <p className={classes('font-extrabold', energy.value + kcal > energy.goal && 'text-tomate-fonce')}>{words.day(energy.value + kcal, energy.goal)}</p>
        )}
      </output>
      <div className="flex flex-wrap gap-2">
        <Button size="petit" variant="jaune" pause={held} onClick={() => onAdd(lines)}>
          {words.add(state.meal)}
        </Button>
        <Button size="petit" variant="blanc" onClick={onOther}>
          {words.other}
        </Button>
      </div>
    </div>
  )
}

function Stepper({ ref, label, mark, allowed, onStep }: { ref?: Ref<HTMLButtonElement>; label: string; mark: string; allowed: boolean; onStep: () => void }) {
  return (
    <Button ref={ref} size="petit" variant="blanc" aria-label={label} pause={!allowed} onClick={onStep} className="min-w-11 px-0">
      <span aria-hidden="true">{mark}</span>
    </Button>
  )
}
