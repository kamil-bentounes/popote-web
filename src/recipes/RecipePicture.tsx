import { useState } from 'react'
import { recipeImageUrl, type RecipeItem } from '../api/ressources/recipes'
import { classes } from '../ui/classes'

// La couleur du carré d'une recette sans photo : toujours la même pour une même recette, de la liste à sa fiche.
const SQUARE_COLORS = ['bg-jaune-pale', 'bg-menthe-pale', 'bg-rose-pale', 'bg-lilas-pale', 'bg-tomate-pale'] as const
const squareColor = (id: string) =>
  SQUARE_COLORS[[...id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % SQUARE_COLORS.length]

interface RecipePictureProps {
  recipe: Pick<RecipeItem, 'id' | 'title' | 'image_id'>
  /** Sa forme, son contour et la taille de l'initiale : la vignette et la fiche n'ont pas les mêmes. */
  className: string
  /** La photo du haut d'une fiche se charge tout de suite ; celles d'une liste, quand elles approchent. */
  eager?: boolean
}

/**
 * La photo de la recette, ou un carré de couleur à son initiale (« Aujourd'hui », C6) quand elle n'en a pas ou que la photo ne
 * charge pas. L'une et l'autre sont décoratives : le titre est écrit tout près.
 */
export function RecipePicture({ recipe, className, eager = false }: RecipePictureProps) {
  const [broken, setBroken] = useState(false)
  const frame = classes('w-full', className)
  if (recipe.image_id !== null && !broken) {
    return (
      <img
        src={recipeImageUrl(recipe.image_id)}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onError={() => setBroken(true)}
        className={classes(frame, 'bg-lilas-pale object-cover')}
      />
    )
  }
  // La première lettre ou le premier chiffre : un titre repris d'un site s'ouvre souvent sur un guillemet.
  const initial = recipe.title?.match(/[\p{L}\p{N}]/u)?.[0].toLocaleUpperCase('fr') ?? ''
  return (
    <span data-recipe-initial aria-hidden="true" className={classes(frame, squareColor(recipe.id), 'grid place-items-center titre')}>
      {initial}
    </span>
  )
}
