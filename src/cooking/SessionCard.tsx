import { Link } from '@tanstack/react-router'
import type { OpenSession } from '../api/ressources/cooking'
import { RecipePicture } from '../recipes/RecipePicture'
import { cooking as texts } from '../textes/cooking'
import { classes } from '../ui/classes'

// Le focus du lien se voit sur toute la carte, comme sur la vignette d'une recette.
const CARD = classes(
  'bloc relative flex flex-col gap-2 rounded-champ p-3 shadow-dur-petit',
  'has-[a:focus-visible]:outline-4 has-[a:focus-visible]:outline-offset-3 has-[a:focus-visible]:outline-encre',
)

interface SessionCardProps {
  session: OpenSession
  /** Son nom dans la liste (`sessionNames`) : deux sessions nées le même jour s'y distinguent par l'heure, puis par leur rang. */
  name: string
  /** Le « … » de la carte, avant la cuisine ; sans lui, la carte n'en a pas. */
  onMore?: () => void
}

/**
 * Une session ouverte (§ 4.2) : son nom, son état en mots, les photos de ses recettes et ses parts. Toute la carte ouvre la session
 * à son étape en cours ; le lien est son nom, étendu sur la carte, et le « … » reste au-dessus.
 */
export function SessionCard({ session, name, onMore }: SessionCardProps) {
  return (
    <article className={CARD}>
      <div className="flex items-start gap-2">
        <h2 className="titre min-w-0 flex-auto text-texte">
          <Link
            to="/cuisiner/session/$id"
            params={{ id: session.id }}
            className="outline-none after:absolute after:inset-0 after:rounded-champ after:content-['']"
          >
            {name}
          </Link>
        </h2>
        {onMore !== undefined && (
          <button
            type="button"
            aria-label={texts.more(name)}
            onClick={onMore}
            className="relative z-10 grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier titre shadow-dur-petit"
          >
            <span aria-hidden="true">…</span>
          </button>
        )}
      </div>
      <p className="flex flex-wrap items-center gap-2 text-note">
        <span className="pastille">{texts.state[session.state]}</span>
        <span>{texts.sessionServings(session.retained_servings, session.target_servings)}</span>
      </p>
      {session.recipes.length > 0 && (
        <ul aria-hidden="true" className="flex gap-1.5">
          {session.recipes.map((recipe) => (
            <li key={recipe.recipe_id} className="size-12 shrink-0">
              <RecipePicture
                recipe={{ id: recipe.recipe_id, title: recipe.title, image_id: recipe.image_id }}
                className="aspect-square rounded-petit border-[length:var(--trait)] border-encre"
              />
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
