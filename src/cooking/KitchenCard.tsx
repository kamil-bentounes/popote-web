import { useQuery } from '@tanstack/react-query'
import { useId, useState, type Ref } from 'react'
import type { CookingSession } from '../api/ressources/cooking'
import type { CardAhead, CurrentCard, OtherCard } from '../api/ressources/cooking-kitchen'
import { recipeSheetOptions } from '../api/ressources/recipes'
import { StrongPhrase } from '../budget/StrongPhrase'
import { formatDuration, formatQuantity } from '../recipes/format'
import type { Phrase } from '../textes/budget'
import { kitchen as texts } from '../textes/kitchen'
import { plan as planTexts } from '../textes/plan'
import { Badge } from '../ui/Badge'
import { classes } from '../ui/classes'
import { Horloge } from '../ui/icones'
import { gestureOf, titleIn } from './kitchenPhrases'

type SessionRecipe = CookingSession['recipes'][number]

const CARD = 'relative flex flex-col gap-2.5 rounded-feuille border-[length:var(--trait)] border-encre bg-creme px-5 pt-4 pb-3.5 text-encre shadow-nuit'
// Une pastille ne passe pas à la ligne (le système) : un titre de recette ou un prénom long déborderait à 320 px.
const PILL = 'pastille titre text-tampon whitespace-normal break-words'
const OWNER = `${PILL} bg-ciel-pale`

interface KitchenCardProps {
  /** La carte en cours, ou sans réseau une carte donnée d'avance (§ 19). */
  card: CurrentCard | CardAhead
  /** `null` : la carte de qui tient le téléphone (« À toi »). */
  owner: string | null
  recipes: readonly SessionRecipe[]
  /** Le geste, focalisable : le focus y va après « Fait » (§ 19). */
  gestureRef?: Ref<HTMLHeadingElement>
}

/**
 * La carte de l'étape (§ 11.1) : à qui elle est, l'appareil, le geste en très gros, ses recettes et sa durée. Toucher la carte la
 * retourne : le texte entier de l'étape (le recto peut le couper) et les ingrédients de ses recettes, aux parts de la session.
 */
export function KitchenCard({ card, owner, recipes, gestureRef }: KitchenCardProps) {
  const [flipped, setFlipped] = useState(false)
  const titleOf = titleIn(recipes)
  const gesture = gestureOf(card)
  const appliance =
    card.appliance === null
      ? null
      : texts.appliance(planTexts.timeline.appliance(card.appliance), card.temperature === null ? null : planTexts.timeline.temperature(card.temperature))
  return (
    <article className={CARD}>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className={OWNER}>{owner === null ? texts.yours : texts.theirs(owner)}</span>
        {appliance !== null && <span className={classes(PILL, 'ms-auto')}>{appliance}</span>}
      </div>
      <h2
        ref={gestureRef}
        tabIndex={-1}
        className={classes('titre break-words', flipped ? 'text-titre-s' : 'line-clamp-4 text-geste leading-[1.02]')}
      >
        {gesture}
      </h2>
      {flipped ? (
        <div className="flex flex-col gap-3">
          {card.recipe_ids.map((recipeId) => {
            const recipe = recipes.find((each) => each.recipe_id === recipeId)
            return <Ingredients key={recipeId} recipeId={recipeId} title={titleOf(recipeId)} servings={recipe?.servings} />
          })}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {card.recipe_ids.map((recipeId) => (
            <Badge key={recipeId} className="titre text-tampon whitespace-normal break-words">
              {titleOf(recipeId)}
            </Badge>
          ))}
          <span className="titre ms-auto inline-flex items-center gap-1.5 text-repere">
            <Horloge className="size-6.5" />
            {texts.duration(formatDuration(card.duration_min))}
          </span>
        </div>
      )}
      {/* Toute la carte se touche ; le bouton la couvre et dit seul ce qu'il fait. */}
      <button
        type="button"
        aria-expanded={flipped}
        onClick={() => setFlipped(!flipped)}
        className="absolute inset-0 cursor-pointer rounded-feuille focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-jaune"
      >
        <span className="sr-seul">{texts.flip(owner)}</span>
      </button>
    </article>
  )
}

/** Les ingrédients d'une recette de la carte, lus seulement une fois la carte retournée. */
function Ingredients({ recipeId, title, servings }: { recipeId: string; title: string; servings: number | undefined }) {
  const sheet = useQuery(recipeSheetOptions(recipeId, servings))
  const headingId = useId()
  return (
    <section className="flex flex-col gap-1">
      <h3 id={headingId} className="titre text-tampon">
        {texts.ingredientsOf(title)}
      </h3>
      {sheet.isPending && <p className="text-note text-gris">{texts.ingredientsLoading}</p>}
      {sheet.isError && <p className="text-note text-gris">{texts.ingredientsFailed}</p>}
      {sheet.isSuccess && (
        // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- WebKit retire la sémantique d'une liste sans puces : le rôle la garde
        <ul role="list" aria-labelledby={headingId} className="flex flex-col">
          {sheet.data.ingredients.map((line) => (
            <li key={line.rank} className="flex items-baseline justify-between gap-3 border-b-2 border-filet py-1.5 last:border-b-0">
              <span className="min-w-0 break-words">{line.food === null ? line.text : planTexts.timeline.capitalized(line.food.name)}</span>
              {line.quantity !== null && <strong className="titre shrink-0">{formatQuantity(line.quantity, line.unit)}</strong>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** La carte d'un autre sur un écran partagé : à qui elle est et son geste, ou qu'il n'a rien pour l'instant. */
export function SharedCard({ owner, card }: { owner: string; card: OtherCard | null }) {
  return (
    <article className={CARD}>
      <span className={classes(OWNER, 'self-start')}>{texts.theirs(owner)}</span>
      {card === null ? <p className="text-texte">{texts.nothingFor(owner)}</p> : <h2 className="titre text-titre-m break-words">{gestureOf(card)}</h2>}
    </article>
  )
}

/** Sans carte : ce que la prochaine étape attend encore, dans la place de la carte ; le focus y va quand « Fait » n'en donne pas d'autre. */
export function NoCard({ phrase, ref }: { phrase: Phrase; ref?: Ref<HTMLParagraphElement> }) {
  return (
    <p
      ref={ref}
      tabIndex={-1}
      className="grid min-h-40 place-items-center rounded-feuille border-[3px] border-dashed border-nuit-trait px-6 py-8 text-center text-titre-s text-papier"
    >
      <span>
        <StrongPhrase phrase={phrase} />
      </span>
    </p>
  )
}
