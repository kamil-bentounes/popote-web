import { getRouteApi, Link } from '@tanstack/react-router'
import { useSession, type SessionRecipe } from '../api/ressources/cooking'
import { isTooMany, SERVINGS_MAX, type RecipeItem } from '../api/ressources/recipes'
import { StrongPhrase } from '../budget/StrongPhrase'
import { phraseDErreur } from '../etats/phrase-erreur'
import { readRecipesAddress, toRecipeSearch } from '../recipes/address'
import { RecipeControls, RecipeGrid } from '../recipes/RecipeBrowser'
import { useRecipeBrowser, type ShowRecipes } from '../recipes/useRecipeBrowser'
import { cooking as texts } from '../textes/cooking'
import { recipes as recipeTexts } from '../textes/recipes'
import { SoonMark } from '../today/SoonMark'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Minus, Plus } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { ProposedMenu } from './ProposedMenu'
import { RECIPES_MAX, useMenuWrites, type MenuOutcome } from './useMenuWrites'

const route = getRouteApi('/_connecte/cuisiner/session/$id/menu')

// Cinq colonnes sur PC (§ 15) dès que la colonne du centre les tient : à 900 px, à côté du menu, cinq vignettes seraient illisibles.
const GRID = 'grid grid-cols-2 gap-3 min-[600px]:grid-cols-3 min-[1200px]:grid-cols-5'
// Sur PC, le menu et son résumé à gauche, les recettes au centre ; au téléphone, une colonne, dans l'ordre du DOM.
const COLUMNS = 'flex flex-col gap-4 min-[900px]:grid min-[900px]:grid-cols-[22rem_minmax(0,1fr)] min-[900px]:items-start min-[900px]:gap-x-7'
const COLUMN = 'flex min-w-0 flex-col gap-4'
// Le menu proposé n'a pas de recettes à mettre à côté : sur PC, il garde la colonne du téléphone, centrée.
const PROPOSED = 'flex flex-col gap-4 min-[900px]:mx-auto min-[900px]:w-full min-[900px]:max-w-180'
const STEP = 'w-11.5 px-0'

/**
 * Le menu d'une session : celui que Popote propose (§ 6.2), ou celui qu'on choisit (§ 6.3). Validé, le menu ne se propose plus.
 * Chacun relit la session lui-même : un rendu qu'il se donne (la fin d'un envoi) voit la session que l'envoi a posée.
 */
export function MenuStep() {
  const { id } = route.useParams()
  const { state } = useSession(id)
  const { propose } = route.useSearch()
  if (propose === true && state === 'menu') {
    return (
      <div className={PROPOSED}>
        <ProposedMenu id={id} />
      </div>
    )
  }
  return <ChosenMenu id={id} />
}

/**
 * Le menu « Je choisis » (spec du monde Cuisiner, § 6.3 et § 4.3) : le compteur des parts retenues sur la cible, ce que Popote en
 * dit, sous la cible ce qu'il propose, les recettes retenues et leurs parts, puis la liste des recettes à retenir d'un « + » (à sa
 * droite sur PC). Tout vient de la session que rend l'API : rien ne change à l'écran avant sa réponse.
 */
function ChosenMenu({ id }: { id: string }) {
  const session = useSession(id)
  const address = route.useSearch()
  const navigate = route.useNavigate()
  const show: ShowRecipes = (next) => void navigate({ search: (previous) => readRecipesAddress({ ...previous, ...next }), replace: true })
  const browser = useRecipeBrowser(toRecipeSearch(address), show)
  const writes = useMenuWrites(id)
  const retained = new Map(session.recipes.map((recipe) => [recipe.recipe_id, recipe.servings]))

  const said =
    writes.outcome === null
      ? (browser.failure ?? (browser.nothing ? <StrongPhrase phrase={recipeTexts.nothing} /> : <Count retained={session.retained_servings} target={session.target_servings} />))
      : <Outcome outcome={writes.outcome} />
  const worried = writes.outcome?.kind === 'failed' || browser.failure !== null

  const action = (recipe: RecipeItem) => {
    const servings = retained.get(recipe.id)
    if (servings !== undefined) return <p className="pastille pastille--menthe">{texts.menu.retainedMark(servings)}</p>
    return (
      <Button
        size="petit"
        className={STEP}
        aria-label={texts.menu.add(recipe.title ?? recipeTexts.untitled)}
        busy={writes.pending.has(recipe.id)}
        onClick={() => writes.retain(recipe.id)}
      >
        <Plus className="size-5" />
      </Button>
    )
  }

  return (
    <div className={COLUMNS}>
      <div className={COLUMN}>
        <p className="titre text-titre-m">{texts.menu.counter(session.retained_servings, session.target_servings)}</p>
        <div className="flex min-h-30 items-center gap-2">
          <Pot etat={worried ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {said}
          </Bubble>
        </div>
        {session.state === 'menu' && session.retained_servings < session.target_servings && (
          <Link from="/cuisiner/session/$id/menu" to="." search={{ propose: true }} className="bouton bouton--blanc">
            {session.recipes.length === 0 ? texts.menu.propose : texts.menu.complete}
          </Link>
        )}
        <Button disabled className="relative">
          {texts.menu.toShopping}
          <SoonMark />
        </Button>
        {session.recipes.length > 0 && (
          <ul aria-label={texts.menu.retained} className="flex flex-col gap-2">
            {session.recipes.map((recipe) => (
              <MenuRow
                key={recipe.recipe_id}
                recipe={recipe}
                busy={writes.pending.has(recipe.recipe_id)}
                change={(servings) => writes.changeServings(recipe.recipe_id, servings)}
              />
            ))}
          </ul>
        )}
      </div>
      <div className={COLUMN}>
        <RecipeControls browser={browser} />
        <RecipeGrid browser={browser} className={GRID} action={action} />
      </div>
    </div>
  )
}

/** Ce qui manque à la cible, ou qu'elle est faite : au-dessus, pas d'alerte (§ 4.3). */
function Count({ retained, target }: { retained: number; target: number }) {
  if (retained < target) return <StrongPhrase phrase={texts.menu.under(target - retained)} />
  return <StrongPhrase phrase={retained === target ? texts.menu.reached(target) : texts.menu.over(retained)} />
}

function Outcome({ outcome }: { outcome: MenuOutcome }) {
  switch (outcome.kind) {
    case 'no_servings':
      return <StrongPhrase phrase={texts.menu.noServings} />
    case 'never':
      return texts.menu.never
    case 'too_many_recipes':
      return texts.menu.tooManyRecipes(RECIPES_MAX)
    case 'stale':
      return texts.menu.stale
    case 'too_late':
      return texts.menu.tooLate
    case 'failed':
      return phraseDErreur(outcome.error).phrase
  }
}

/** Une recette retenue : ses parts, une de moins (sous une, elle quitte le menu) ou une de plus (20 au plus). */
function MenuRow({ recipe, busy, change }: { recipe: SessionRecipe; busy: boolean; change: (servings: number) => void }) {
  const title = recipe.title ?? recipeTexts.untitled
  return (
    <li className="bloc flex flex-col gap-1 px-4 py-3">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-auto titre text-texte break-words">{title}</p>
        <Button
          size="petit"
          variant="blanc"
          className={STEP}
          aria-label={texts.menu.fewer(title)}
          busy={busy}
          onClick={() => change(recipe.servings - 1)}
        >
          <Minus className="size-5" />
        </Button>
        <span className="shrink-0 text-texte font-extrabold">{texts.menu.servings(recipe.servings)}</span>
        <Button
          size="petit"
          variant="blanc"
          className={STEP}
          aria-label={texts.menu.more(title)}
          busy={busy}
          disabled={recipe.servings >= SERVINGS_MAX}
          onClick={() => change(recipe.servings + 1)}
        >
          <Plus className="size-5" />
        </Button>
      </div>
      {recipe.recipe_servings !== null && isTooMany(recipe.servings, recipe.recipe_servings) && (
        <p className="text-note">
          <StrongPhrase phrase={texts.menu.tooMany} />
        </p>
      )}
    </li>
  )
}
