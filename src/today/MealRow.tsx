import type { MealRow, Today } from '../api/ressources/today'
import { today as texts } from '../textes/today'
import { Block } from '../ui/Block'

// La ligne du repas du moment (spec, § 4.3), en lecture : la photo du plat, la petite ligne, le nom. Ses boutons et ses liens
// (« Mangé », « Autre chose ? », « Annuler », « + Dessert », « Noter ») viennent avec les écritures du repas.

const SQUARE = 'grid size-14.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] titre text-titre-s'

function smallLine(state: Today): string {
  const { meal_row: row } = state
  if (row.last_entry?.kind === 'addition') return texts.mealRow.added
  switch (row.state) {
    case 'eaten':
      return texts.mealRow.eaten
    case 'other_noted':
      return row.last_entry?.estimated === true ? texts.mealRow.estimated : texts.mealRow.noted
    case 'planned':
    case 'nothing_planned':
      return texts.mealRow.moment(state.meal)
  }
}

/** Aucune route ne sert encore la photo d'un plat : il montre un carré de couleur à son initiale (le cas « plat sans photo »). */
function Picture({ row }: { row: MealRow }) {
  if (row.dish === null) {
    return (
      <span aria-hidden="true" className={`${SQUARE} border-dashed border-gris text-gris`}>
        {texts.mealRow.unknownMark}
      </span>
    )
  }
  if (row.state === 'other_noted') {
    return (
      <span aria-hidden="true" className={`${SQUARE} border-encre bg-jaune-pale`}>
        {texts.mealRow.estimateMark}
      </span>
    )
  }
  return (
    <span aria-hidden="true" className="relative shrink-0">
      <span data-dish-initial className={`${SQUARE} border-encre bg-rose-pale`}>
        {row.dish.name.charAt(0).toLocaleUpperCase('fr')}
      </span>
      {row.state === 'eaten' && <span className="tampon absolute top-1/2 left-1/2 -translate-1/2 px-1.5 py-0 text-pastille whitespace-nowrap">{texts.mealRow.stamp}</span>}
    </span>
  )
}

/** La ligne du repas ; avant la réponse, sa forme vide, sans un mot. */
export function MealRowView({ state }: { state: Today | undefined }) {
  return (
    <Block data-meal-row className="flex min-h-19 items-center gap-3 py-2 pr-3 pl-2">
      {state === undefined ? (
        <>
          <span aria-hidden="true" className="squelette size-14.5 shrink-0" />
          <span aria-hidden="true" className="flex flex-auto flex-col gap-1.5">
            <span className="squelette h-3.5 w-16" />
            <span className="squelette h-5 w-44" />
          </span>
        </>
      ) : (
        <>
          <Picture row={state.meal_row} />
          <div className="flex min-w-0 flex-auto flex-col">
            <span className="text-note text-gris">{smallLine(state)}</span>
            <span className="line-clamp-2 text-champ leading-[1.1] font-extrabold">{state.meal_row.dish?.name ?? texts.mealRow.nothingPlanned}</span>
          </div>
        </>
      )}
    </Block>
  )
}
