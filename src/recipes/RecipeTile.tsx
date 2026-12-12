import { useState } from 'react'
import { recipeImageUrl, type RecipeItem } from '../api/ressources/recipes'
import { recipes as texts } from '../textes/recipes'
import { Enter } from '../ui/Enter'
import { formatDuration, formatKcal } from './format'

// La couleur du carré d'une recette sans photo : toujours la même pour une même recette, d'une page ou d'un filtre à l'autre.
const SQUARE_COLORS = ['bg-jaune-pale', 'bg-menthe-pale', 'bg-rose-pale', 'bg-lilas-pale', 'bg-tomate-pale'] as const
const squareColor = (id: string) =>
  SQUARE_COLORS[[...id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % SQUARE_COLORS.length]

const PICTURE = 'aspect-4/3 w-full rounded-petit border-[length:var(--trait)] border-encre'

/**
 * La photo de la recette, ou un carré de couleur à son initiale (« Aujourd'hui », C6) quand elle n'en a pas ou que la photo ne
 * charge pas. L'une et l'autre sont décoratives : le titre est écrit juste dessous.
 */
function RecipePicture({ recipe }: { recipe: RecipeItem }) {
  const [broken, setBroken] = useState(false)
  if (recipe.image_id !== null && !broken) {
    return (
      <img
        src={recipeImageUrl(recipe.image_id)}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setBroken(true)}
        className={`${PICTURE} bg-lilas-pale object-cover`}
      />
    )
  }
  const initial = [...(recipe.title?.trim() ?? '')][0]?.toLocaleUpperCase('fr') ?? ''
  return (
    <span
      data-recipe-initial
      aria-hidden="true"
      className={`${PICTURE} ${squareColor(recipe.id)} grid place-items-center titre text-titre-l`}
    >
      {initial}
    </span>
  )
}

/** Une vignette de la liste (§ 7.1) : la photo, le titre, le temps pour toi, l'énergie d'une part et, avec le frigo, ce qui manque. */
export function RecipeTile({ recipe, rank }: { recipe: RecipeItem; rank: number }) {
  return (
    <Enter as="li" rang={rank} className="min-w-0">
      <article className="bloc flex h-full flex-col gap-2 rounded-champ p-2.5 shadow-dur-petit">
        <RecipePicture recipe={recipe} />
        <h2 className="titre text-texte break-words">{recipe.title ?? texts.untitled}</h2>
        <p className="mt-auto flex flex-col text-note texte-doux">
          {recipe.active_min !== null && <span>{texts.forYou(formatDuration(recipe.active_min))}</span>}
          {recipe.kcal !== null && <span>{formatKcal(recipe.kcal)}</span>}
        </p>
        {recipe.missing_count !== null && (
          <p
            className={`pastille max-w-full self-start whitespace-normal ${recipe.missing_count === 0 ? 'pastille--menthe' : 'pastille--rose'}`}
          >
            {texts.missing(recipe.missing_count)}
          </p>
        )}
      </article>
    </Enter>
  )
}
