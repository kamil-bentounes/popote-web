import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { daysKey } from '../../api/ressources/day'
import { dishOptions, type DishDetail } from '../../api/ressources/dish'
import { foodsOptions, type EditableFood } from '../../api/ressources/foods'
import { fridgeKey, fridgeOptions, type FridgeDish } from '../../api/ressources/fridge'
import { habitsOptions, type Habit } from '../../api/ressources/habits'
import { reviewsKey } from '../../api/ressources/review'
import { postMealEntry, postMemberMealEntry, todayOptions, type NewMealEntry } from '../../api/ressources/today'
import { weekOptions } from '../../api/ressources/week'
import { reessaie } from '../../api/reprises'
import { StrongPhrase } from '../../budget/StrongPhrase'
import { useEnLigne } from '../../etats/reseau'
import { today as todayTexts } from '../../textes/today'
import { week as texts } from '../../textes/week'
import { isUsable, usualLines, valuesOf } from '../../today/dessert'
import { stockDishOf, type StockValues } from '../../today/other'
import { Bubble, Dots, PopoteSheet } from '../../today/PopoteSheet'
import { Button } from '../../ui/Button'
import { focusOnMount } from '../../ui/focusOnMount'
import { WriteLine } from './WriteLine'

const SHORTCUTS = 3
const CATCH_UP_KEY = ['catch-up'] as const

/** Le repas visé : son jour, son bloc, la part qui y était prévue (ce qu'on dit avoir mangé la remplace) et le membre pour qui l'on note. */
export interface SayTarget {
  day: string
  block: 'lunch' | 'dinner' | 'rest'
  portionId: string | null
  personId: string
}

type Choice = { kind: 'dish'; dish: FridgeDish } | { kind: 'habit'; habit: Habit }

/** Ce que « Noter » écrira, et les valeurs qu'en dit le récapitulatif. */
interface Recap {
  label: string
  values: StockValues
  entry: Pick<NewMealEntry, 'items' | 'habit_id'>
}

type SayWrite = { personId: string; entry: NewMealEntry; key: CleIdempotence }
type SayFailure = { status: 'uncertain' | 'refused'; write: SayWrite }

// Le serveur traite encore la même clé : l'issue n'est pas connue, et rejouer la même clé ne notera rien deux fois.
const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

const choiceName = (choice: Choice) => (choice.kind === 'dish' ? todayTexts.other.dish(choice.dish.short_name) : choice.habit.name)

/** Une part du plat qui se mange sur ce repas : pas cuite après lui, que le serveur refuserait. */
function stockRecap(detail: DishDetail, day: string): Recap | null {
  for (const portion of detail.portions) {
    const stock = portion.cooked_on !== null && portion.cooked_on > day ? null : stockDishOf(detail, portion.portion_id)
    if (stock !== null) return { label: detail.dish.short_name, values: stock.values, entry: { items: [{ type: 'stock_dish', dish: stock.dish }] } }
  }
  return null
}

/** Une habitude à ses quantités habituelles, comme « + Dessert » quand Popote se repose ; rien si un de ses aliments a disparu. */
function habitRecap(habit: Habit, foods: readonly EditableFood[]): Recap | null {
  const lines = usualLines(habit)
  const values = lines.map((line) => {
    const food = foods.find((known) => known.id === line.foodId)
    return food === undefined ? null : valuesOf(line, food)
  })
  if (values.some((value) => value === null)) return null
  const known = values.filter((value) => value !== null)
  return {
    label: habit.name,
    values: {
      kcal: known.reduce((sum, value) => sum + value.kcal, 0),
      protein: Math.round(known.reduce((sum, value) => sum + value.protein, 0)),
      estimated: false,
    },
    entry: { habit_id: habit.id, items: lines.map(({ foodId, quantity, unit }) => ({ type: 'food', food_id: foodId, quantity: { amount: quantity, unit } })) },
  }
}

/**
 * La saisie d'« Aujourd'hui » visée sur un repas de la semaine (§ 5.3, § 6, § 6.1). Ses raccourcis se notent sans Popote, même au
 * repos (« Aujourd'hui » § 8) : les plats du frigo d'avant ce repas (le reste de la journée n'en prend pas), puis les habitudes à leurs
 * quantités habituelles. Le récapitulatif dit les valeurs ; « Noter » écrit, fait relire ce que la note change (la semaine, les
 * journées, le frigo, les repas à rattraper, le bilan), puis `onNoted`. La part prévue n'a pas de sort choisi d'office : elle attend
 * sa réponse. Une note à l'issue inconnue se rejoue à l'identique ; rouverte, la feuille repart des raccourcis.
 */
export function SaySheet({
  me,
  target,
  when,
  name,
  dishes: withDishes = true,
  open,
  onClose,
  onNoted,
  afterClose,
}: {
  me: string
  target: SayTarget
  /** Le moment du repas, comme la semaine le dit : « vendredi soir ». */
  when: string
  /** Le membre pour qui l'on note, `null` pour moi. */
  name: string | null
  /** Les plats du frigo en raccourcis ; sans eux (« Manger en plus » les a sur ses étagères), les habitudes seulement. */
  dishes?: boolean
  open: boolean
  onClose: () => void
  onNoted: () => void
  afterClose?: () => void
}) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const [chosen, setChosen] = useState<Choice | null>(null)
  // Un raccourci a été choisi depuis l'ouverture : ceux qui reviennent prennent le focus ; à l'ouverture, il reste au champ.
  const [chosenOnce, setChosenOnce] = useState(false)
  const [failure, setFailure] = useState<SayFailure | null>(null)
  const [openSeen, setOpenSeen] = useState(open)
  if (openSeen !== open) {
    setOpenSeen(open)
    if (open) {
      setChosen(null)
      setChosenOnce(false)
      setFailure(null)
    }
  }
  const { day, block, portionId, personId } = target
  // Le reste de la journée ne prend pas de plat. Le frigo lu ailleurs reste en cache même éteint : `offersDishes` garde aussi la liste.
  const offersDishes = withDishes && block !== 'rest'
  const dishes = useQuery({
    ...fridgeOptions(null),
    enabled: open && offersDishes,
    select: (fridge) => fridge.places.fridge.dishes.filter((dish) => dish.portions > 0 && !(dish.cooked_on !== null && dish.cooked_on > day)).slice(0, SHORTCUTS),
  })
  const habits = useQuery({ ...habitsOptions, enabled: open, select: (all) => all.filter(isUsable).slice(0, SHORTCUTS) })
  const foods = useQuery({ ...foodsOptions, enabled: chosen?.kind === 'habit' })
  const detail = useQuery({ ...dishOptions(chosen?.kind === 'dish' ? chosen.dish.dish_id : ''), enabled: chosen?.kind === 'dish' })

  const read = chosen?.kind === 'dish' ? detail : foods
  const recap = chosen?.kind === 'dish' ? detail.data && stockRecap(detail.data, day) : chosen?.kind === 'habit' && foods.data ? habitRecap(chosen.habit, foods.data) : undefined
  const failed = chosen !== null && !read.isFetching && (read.isError || recap === null)

  const mutation = useMutation({
    retry: reessaie,
    mutationFn: (write: SayWrite) => (write.personId === me ? postMealEntry(write.entry, write.key) : postMemberMealEntry(write.personId, write.entry, write.key)),
    onSuccess: () => {
      for (const queryKey of [weekOptions.queryKey, todayOptions.queryKey, daysKey, fridgeKey, CATCH_UP_KEY, reviewsKey]) void queryClient.invalidateQueries({ queryKey })
      onNoted()
    },
    onError: (error, write) => setFailure({ status: unknownOutcome(error) ? 'uncertain' : 'refused', write }),
  })
  // L'état de la mutation ne se rend qu'après coup : deux appuis dans la même tâche (un double appui) le verraient libre tous les deux.
  const sending = useRef(false)
  const start = (write: SayWrite) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    mutation.mutate(write, { onSettled: () => void (sending.current = false) })
  }

  function choose(choice: Choice) {
    setChosen(choice)
    setChosenOnce(true)
    setFailure(null)
    if (choice.kind === 'dish' && chosen?.kind === 'dish' && choice.dish.dish_id === chosen.dish.dish_id) void detail.refetch()
  }

  const offered: Choice[] =
    chosen === null || failed
      ? [...((offersDishes && dishes.data) || []).map((dish) => ({ kind: 'dish' as const, dish })), ...(habits.data ?? []).map((habit) => ({ kind: 'habit' as const, habit }))]
      : []
  const refused = failure?.status === 'refused'
  return (
    <PopoteSheet
      open={open}
      onClose={onClose}
      afterClose={afterClose}
      heading={{ title: todayTexts.other.title, line: texts.catchUp.sayLine(when, name) }}
      shortcuts={
        offered.length === 0
          ? null
          : offered.map((choice, index) => (
              <Button
                key={choice.kind === 'dish' ? choice.dish.dish_id : choice.habit.id}
                ref={chosenOnce && index === 0 ? focusOnMount : undefined}
                size="petit"
                variant="blanc"
                onClick={() => choose(choice)}
              >
                {choiceName(choice)}
              </Button>
            ))
      }
      target={{ day, meal: block, portion_id: portionId, ...(personId === me ? {} : { person_id: personId }) }}
    >
      {chosen !== null && (
        <>
          <Bubble from="person" segments={[{ t: 'txt', v: choiceName(chosen) }]} />
          {failed ? (
            <Bubble from="popote">
              <StrongPhrase phrase={chosen.kind === 'habit' && recap === null ? todayTexts.dessert.obsolete : todayTexts.other.failed} />
            </Bubble>
          ) : recap == null || read.isFetching ? (
            <Dots />
          ) : (
            <Bubble from="popote">
              {refused ? <StrongPhrase phrase={texts.say.refused} /> : <RecapPhrase recap={recap} when={when} name={name} />}
              {/* À l'issue inconnue, seul « Réessayer » de la petite ligne rejoue la note, sous sa clé : une autre la noterait deux fois. */}
              {failure?.status !== 'uncertain' && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {/* Refusée, la note repart sous une autre clé : la même rendrait le même refus. */}
                  <Button
                    ref={focusOnMount}
                    size="petit"
                    variant="jaune"
                    busy={mutation.isPending}
                    onClick={() => start({ personId, key: nouvelleCle(), entry: { id: crypto.randomUUID(), day, meal: block, ...recap.entry } })}
                  >
                    {refused ? texts.write.retry : texts.say.note}
                  </Button>
                  <Button size="petit" variant="blanc" onClick={() => setChosen(null)}>
                    {texts.say.correct}
                  </Button>
                </div>
              )}
              {/* Le refus, la bulle le dit déjà. */}
              <WriteLine
                change={{ pending: mutation.isPaused && !online, busy: mutation.isPending, failure: refused ? null : failure, retry: (write) => start(write.write) }}
              />
            </Bubble>
          )}
        </>
      )}
    </PopoteSheet>
  )
}

/** Le récapitulatif de ce que « Noter » écrira : la pastille « estimé » suit son nom quand ses valeurs sont estimées (« Aujourd'hui » § 5.4). */
function RecapPhrase({ recap, when, name }: { recap: Recap; when: string; name: string | null }) {
  const phrase = texts.say.recap(recap.label, recap.values, when, name)
  return (
    <>
      <strong>{phrase.strong}</strong>
      {recap.values?.estimated === true && (
        <>
          {' '}
          <span className="pastille">{todayTexts.other.estimated}</span>
        </>
      )}
      {phrase.after}
    </>
  )
}
