import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { dishOptions } from '../api/ressources/dish'
import { mealChoicesOptions, type MealChoice } from '../api/ressources/meals'
import type { StockDishChoice, Today } from '../api/ressources/today'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { focusOnMount } from '../ui/focusOnMount'
import { otherDishes, stockDishOf, type StockValues } from './other'
import { Bubble, Dots, PopoteSheet } from './PopoteSheet'

const words = texts.other

/**
 * La feuille « Qu'as-tu mangé ? » (spec § 5.5) : la feuille de Popote, avec pour raccourcis les autres plats du frigo. Popote
 * récapitule le plat choisi avec ses valeurs ; « Noter » le note à la place du plat prévu, « Corriger » revient aux plats. Ce qu'on
 * écrit dans le champ part à Popote, qui l'estime. Rouverte, la feuille repart du choix. Au clavier (§ 12), le focus suit ce qui
 * remplace le bouton touché : « Noter » après un choix, le premier raccourci après « Corriger » ou un échec.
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
  const [chosen, setChosen] = useState<MealChoice | null>(null)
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
  const choices = useQuery({
    ...mealChoicesOptions(state.day, state.meal),
    enabled: open,
    select: ({ choices: all }) => otherDishes(all, state.meal_row.dish?.short_name),
  })
  const detail = useQuery({ ...dishOptions(chosen?.dish.dish_id ?? ''), enabled: chosen !== null })
  const stock = chosen !== null && detail.data !== undefined ? stockDishOf(detail.data, chosen.portion_id) : null
  const failed = chosen !== null && !detail.isFetching && (detail.isError || (detail.data !== undefined && stock === null))

  // Un plat illisible, ou qui n'a plus la part que la semaine proposait : les raccourcis se relisent, pour ne pas reproposer une part partie.
  const { refetch: rereadChoices } = choices
  useEffect(() => {
    if (failed) void rereadChoices()
  }, [failed, rereadChoices])

  function choose(choice: MealChoice) {
    setChosen(choice)
    setChosenOnce(true)
    if (choice.dish.dish_id === chosen?.dish.dish_id) void detail.refetch()
  }

  const offered = chosen === null || failed ? (choices.data ?? []) : []
  return (
    <PopoteSheet
      open={open}
      onClose={onClose}
      afterClose={afterClose}
      heading={{ title: words.title, line: words.line }}
      shortcuts={
        offered.length === 0
          ? null
          : offered.map((choice, index) => (
              <Button
                key={choice.dish.dish_id}
                ref={chosenOnce && index === 0 ? focusOnMount : undefined}
                size="petit"
                variant="blanc"
                onClick={() => choose(choice)}
              >
                {words.dish(choice.dish.short_name)}
              </Button>
            ))
      }
    >
      {chosen !== null && (
        <>
          <Bubble from="person" segments={[{ t: 'txt', v: words.dish(chosen.dish.short_name) }]} />
          {failed ? (
            <Bubble from="popote">
              <StrongPhrase phrase={words.failed} />
            </Bubble>
          ) : stock === null || detail.isFetching ? (
            <Dots />
          ) : (
            <Bubble from="popote">
              <Recap dish={chosen.dish.short_name} values={stock.values} meal={state.meal} />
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
function Recap({ dish, values, meal }: { dish: string; values: StockValues; meal: Today['meal'] }) {
  const recap = words.recap(dish, values, meal)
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
