import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { dishOptions } from '../api/ressources/dish'
import { mealChoicesOptions, type MealChoice } from '../api/ressources/meals'
import type { StockDishChoice, Today } from '../api/ressources/today'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { otherDishes, stockDishOf } from './other'
import { Bubble, Dots, PopoteSheet } from './PopoteSheet'

const words = texts.other

/**
 * La feuille « Qu'as-tu mangé ? » (spec § 5.5) : la feuille de Popote, avec pour raccourcis les autres plats du frigo. Popote
 * récapitule le plat choisi avec ses valeurs ; « Noter » le note à la place du plat prévu, « Corriger » revient aux plats. Ce qu'on
 * écrit dans le champ part à Popote, qui l'estime. Rouverte, la feuille repart du choix.
 */
export function OtherSheet({
  open,
  onClose,
  state,
  held,
  onNote,
}: {
  open: boolean
  onClose: () => void
  state: Today
  /** Une écriture de la ligne est en cours : « Noter » attend. */
  held: boolean
  onNote: (dish: StockDishChoice) => void
}) {
  const [chosen, setChosen] = useState<MealChoice | null>(null)
  const [openSeen, setOpenSeen] = useState(open)
  if (openSeen !== open) {
    setOpenSeen(open)
    if (open) setChosen(null)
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
    if (choice.dish.dish_id === chosen?.dish.dish_id) void detail.refetch()
  }

  const offered = chosen === null || failed ? (choices.data ?? []) : []
  return (
    <PopoteSheet
      open={open}
      onClose={onClose}
      heading={{ title: words.title, line: words.line }}
      shortcuts={
        offered.length === 0
          ? null
          : offered.map((choice) => (
              <Button key={choice.dish.dish_id} size="petit" variant="blanc" onClick={() => choose(choice)}>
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
              <StrongPhrase phrase={words.recap(chosen.dish.short_name, stock.kcal, stock.protein, state.meal)} />
              <div className="mt-2.5 flex flex-wrap gap-2">
                {/* La feuille se ferme à la note : un second appui avant sa disparition ne note rien. */}
                <Button size="petit" variant="jaune" pause={held} onClick={() => open && onNote(stock.dish)}>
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
