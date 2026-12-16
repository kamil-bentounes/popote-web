import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { RecipeItem } from '../api/ressources/recipes'
import { recipes as texts } from '../textes/recipes'
import { classes } from '../ui/classes'
import { Enter } from '../ui/Enter'
import { formatDuration, formatKcal } from './format'
import { RecipePicture } from './RecipePicture'

// Le focus du lien se voit sur toute la vignette : l'anneau d'encre de tout contrôle du système.
const TILE = classes(
  'bloc relative flex h-full flex-col gap-2 rounded-champ p-2.5 shadow-dur-petit transition-transform has-[a:hover]:-translate-y-0.5',
  'has-[a:focus-visible]:outline-4 has-[a:focus-visible]:outline-offset-3 has-[a:focus-visible]:outline-encre',
)

/**
 * Une vignette de la liste (§ 7.1) : la photo, le titre, le temps pour toi, l'énergie d'une part et, avec le frigo, ce qui manque.
 * Toute la vignette ouvre la fiche, mais le lien est le titre (étendu sur la vignette) : son nom est le titre, pas tout ce qu'elle dit.
 * Ce que la vignette porte en plus (`children`, « + » au menu) passe au-dessus du lien étendu. Le titre est un `h2` sous celui de
 * l'écran, un `h3` sous celui d'une section (`heading`).
 */
export function RecipeTile({
  recipe,
  rank,
  heading: Heading = 'h2',
  children,
}: {
  recipe: RecipeItem
  rank: number
  heading?: 'h2' | 'h3'
  children?: ReactNode
}) {
  return (
    <Enter as="li" rang={rank} className="min-w-0">
      <article className={TILE}>
        <RecipePicture recipe={recipe} className="aspect-4/3 rounded-petit border-[length:var(--trait)] border-encre text-titre-l" />
        <Heading className="titre text-texte wrap-break-word hyphens-auto">
          <Link
            to="/recettes/$id"
            params={{ id: recipe.id }}
            className="outline-none after:absolute after:inset-0 after:rounded-champ after:content-['']"
          >
            {recipe.title ?? texts.untitled}
          </Link>
        </Heading>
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
        {children !== undefined && <div className="relative z-10 flex">{children}</div>}
      </article>
    </Enter>
  )
}
