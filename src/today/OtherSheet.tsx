import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { dishOptions, selectionOptions, type DishPortion } from '../api/ressources/dish'
import { foyerOptions, type Foyer } from '../api/ressources/foyer'
import { fridgeOptions, type FridgeDish } from '../api/ressources/fridge'
import type { StockDishChoice, Today } from '../api/ressources/today'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { week as weekTexts } from '../textes/week'
import { Button } from '../ui/Button'
import { focusOnMount } from '../ui/focusOnMount'
import { momentIn } from '../week/meal/phrases'
import { otherDishes, portionToEat, stockDishOf, type StockValues } from './other'
import { Bubble, Dots, PopoteSheet } from './PopoteSheet'

const words = texts.other
type PlannedOn = NonNullable<DishPortion['planned_on']>
// Assez pour que la part libre, s'il en reste une, soit dans la sélection ; le serveur n'en rend pas plus.
const SELECTION_MAX = 50

/** « Il en manquera une à Léa dimanche soir. », « Il t'en manquera une demain midi. » : le repas à venir que la part prise quitte. */
function missingSentence(planned: PlannedOn, today: string, foyer: Foyer): string {
  const member = foyer.members.find((candidate) => candidate.id === planned.person_id)
  const name = member?.is_me === true ? null : (member?.first_name ?? weekTexts.bubble.someone)
  return weekTexts.eatMore.missing(momentIn(today, planned.day, planned.meal), name).strong
}

/**
 * La feuille « Qu'as-tu mangé ? » (spec § 5.5) : la feuille de Popote, avec pour raccourcis les autres plats du frigo. Popote
 * récapitule le plat choisi avec ses valeurs, et le repas prévu que sa part quittera ; « Noter » le note à la place du plat prévu,
 * « Corriger » revient aux plats. Ce qu'on écrit dans le champ part à Popote, qui l'estime. Rouverte, la feuille repart du choix. Au
 * clavier (§ 12), le focus suit ce qui remplace le bouton touché : « Noter » après un choix, le premier raccourci après « Corriger »
 * ou un échec.
 */
export function OtherSheet({
  open,
  onClose,
  state,
  held,
  onNote,
  afterClose,
}: {
  open: boolean
  onClose: () => void
  /** La feuille a fini de se fermer (après « Noter », la croix ou Échap). */
  afterClose?: () => void
  state: Today
  /** Une écriture de la ligne est en cours : « Noter » attend. */
  held: boolean
  onNote: (dish: StockDishChoice) => void
}) {
  const [chosen, setChosen] = useState<FridgeDish | null>(null)
  // Un plat a été choisi depuis l'ouverture : les raccourcis qui reviennent prennent le focus ; à l'ouverture, il reste au champ.
  const [chosenOnce, setChosenOnce] = useState(false)
  const [openSeen, setOpenSeen] = useState(open)
  if (openSeen !== open) {
    setOpenSeen(open)
    if (open) {
      setChosen(null)
      setChosenOnce(false)
    }
  }
  const dishes = useQuery({ ...fridgeOptions(null), enabled: open, select: (fridge) => otherDishes(fridge, state.meal_row.dish?.short_name) })
  const dishId = chosen?.dish_id ?? ''
  const detail = useQuery({ ...dishOptions(dishId), enabled: chosen !== null })
  const selection = useQuery({
    ...selectionOptions(dishId, 'eat', Math.min(SELECTION_MAX, Math.max(1, detail.data?.portions.length ?? 1))),
    enabled: chosen !== null && detail.data !== undefined && !detail.isFetching,
  })
  const thisMeal = state.meal_row.dish?.portion_id ?? null
  const portion = detail.data !== undefined && selection.data !== undefined ? portionToEat(detail.data, selection.data.portions, thisMeal) : null
  const stock = portion !== null && detail.data !== undefined ? stockDishOf(detail.data, portion.portion_id) : null
  // Le repas à venir que la part quitte, s'il n'est pas celui-ci : son membre se nomme, le foyer se lit pour lui seul.
  const planned = portion === null || portion.portion_id === thisMeal ? null : portion.planned_on
  const ahead = planned !== null && planned.day >= state.day ? planned : null
  const foyer = useQuery({ ...foyerOptions, enabled: ahead !== null })
  const reading = detail.isFetching || selection.isFetching || (ahead !== null && foyer.isFetching)
  const unread = detail.isError || selection.isError || (ahead !== null && foyer.isError)
  const failed = chosen !== null && !reading && (unread || (selection.data !== undefined && stock === null))
  const missing = ahead === null ? null : foyer.data && missingSentence(ahead, state.day, foyer.data)

  // Un plat illisible, ou qui n'a plus de part à manger au frigo : les raccourcis se relisent, pour ne pas le reproposer.
  const { refetch: rereadDishes } = dishes
  useEffect(() => {
    if (failed) void rereadDishes()
  }, [failed, rereadDishes])

  function choose(dish: FridgeDish) {
    setChosen(dish)
    setChosenOnce(true)
    if (dish.dish_id === chosen?.dish_id) void detail.refetch()
  }

  const offered = chosen === null || failed ? (dishes.data ?? []) : []
  return (
    <PopoteSheet
      open={open}
      onClose={onClose}
      afterClose={afterClose}
      heading={{ title: words.title, line: words.line }}
      shortcuts={
        offered.length === 0
          ? null
          : offered.map((dish, index) => (
              <Button
                key={dish.dish_id}
                ref={chosenOnce && index === 0 ? focusOnMount : undefined}
                size="petit"
                variant="blanc"
                onClick={() => choose(dish)}
              >
                {words.dish(dish.short_name)}
              </Button>
            ))
      }
    >
      {chosen !== null && (
        <>
          <Bubble from="person" segments={[{ t: 'txt', v: words.dish(chosen.short_name) }]} />
          {failed ? (
            <Bubble from="popote">
              <StrongPhrase phrase={words.failed} />
            </Bubble>
          ) : stock === null || missing === undefined || reading ? (
            <Dots />
          ) : (
            <Bubble from="popote">
              <Recap dish={chosen.short_name} values={stock.values} meal={state.meal} missing={missing} />
              <div className="mt-2.5 flex flex-wrap gap-2">
                {/* La feuille se ferme à la note : un second appui avant sa disparition ne note rien. */}
                <Button ref={focusOnMount} size="petit" variant="jaune" pause={held} onClick={() => open && onNote(stock.dish)}>
                  {words.note}
                </Button>
                <Button size="petit" variant="blanc" onClick={() => setChosen(null)}>
                  {words.correct}
                </Button>
              </div>
            </Bubble>
          )}
        </>
      )}
    </PopoteSheet>
  )
}

/** Le récapitulatif du plat choisi : la pastille « estimé » suit son nom quand ses valeurs sont estimées (§ 5.4). */
function Recap({ dish, values, meal, missing }: { dish: string; values: StockValues; meal: Today['meal']; missing: string | null }) {
  const recap = words.recap(dish, values, meal, missing)
  return (
    <>
      <strong>{recap.strong}</strong>
      {values?.estimated === true && (
        <>
          {' '}
          <span className="pastille">{words.estimated}</span>
        </>
      )}
      {recap.after}
    </>
  )
}
