import { getRouteApi, Link } from '@tanstack/react-router'
import { useEffect, useRef, type Ref } from 'react'
import { useSession, type SessionRecipe } from '../api/ressources/cooking'
import { isTooMany, SERVINGS_MAX, type RecipeItem } from '../api/ressources/recipes'
import { StrongPhrase } from '../budget/StrongPhrase'
import { readRecipesAddress, toRecipeSearch } from '../recipes/address'
import { RecipeControls, RecipeGrid } from '../recipes/RecipeBrowser'
import { useRecipeBrowser, type ShowRecipes } from '../recipes/useRecipeBrowser'
import { cooking as texts } from '../textes/cooking'
import { recipes as recipeTexts } from '../textes/recipes'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Minus, Plus } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { ProposedMenu } from './ProposedMenu'
import { MenuOutcomePhrase } from './MenuOutcomePhrase'
import { useStepLimit } from './step-limit'
import { useMenuWrites } from './useMenuWrites'

const route = getRouteApi('/_connecte/cuisiner/session/$id/menu')

// Cinq colonnes sur PC (§ 15) dès que la colonne des recettes les tient, chaque vignette à 120 px au moins : elle se mesure elle-même
// (`@container`), la place que laissent le menu et Popote changeant avec la fenêtre.
const GRID = 'grid grid-cols-2 gap-3 @min-[33rem]:grid-cols-3 @min-[40.5rem]:grid-cols-5'
// Sur PC, le menu et son résumé à gauche, les recettes au centre ; au téléphone, une colonne, dans l'ordre du DOM.
const COLUMNS = 'flex flex-col gap-4 deux-colonnes:grid deux-colonnes:grid-cols-[22rem_minmax(0,1fr)] deux-colonnes:items-start deux-colonnes:gap-x-7'
const COLUMN = 'flex min-w-0 flex-col gap-4'
const STEP = 'w-11.5 px-0'

const focusLost = () => document.activeElement === null || document.activeElement === document.body

/**
 * Le menu d'une session : celui que Popote propose (§ 6.2), ou celui qu'on choisit (§ 6.3). Validé, le menu ne se propose plus.
 * Chacun relit la session lui-même : un rendu qu'il se donne (la fin d'un envoi) voit la session que l'envoi a posée.
 */
export function MenuStep() {
  const { id } = route.useParams()
  const { state } = useSession(id)
  const { propose } = route.useSearch()
  const proposed = propose === true && state === 'menu'

  // D'un menu à l'autre l'adresse garde son chemin : la coque ne déplace pas le focus, et le lien activé part avec le menu qu'il
  // quitte. Il va à ce que dit Popote du menu qui arrive.
  const said = useRef<HTMLParagraphElement>(null)
  const shown = useRef(proposed)
  useEffect(() => {
    if (shown.current === proposed) return
    shown.current = proposed
    if (focusLost()) said.current?.focus()
  }, [proposed])

  return proposed ? <ProposedMenu id={id} saidRef={said} /> : <ChosenMenu id={id} saidRef={said} />
}

/**
 * Le menu « Je choisis » (spec du monde Cuisiner, § 6.3 et § 4.3) : le compteur des parts retenues sur la cible, ce que Popote en
 * dit, sous la cible ce qu'il propose, les recettes retenues et leurs parts, puis la liste des recettes à retenir d'un « + » (à sa
 * droite sur PC). Tout vient de la session que rend l'API : rien ne change à l'écran avant sa réponse.
 */
function ChosenMenu({ id, saidRef }: { id: string; saidRef: Ref<HTMLParagraphElement> }) {
  const session = useSession(id)
  const address = route.useSearch()
  const navigate = route.useNavigate()
  const show: ShowRecipes = (next) => void navigate({ search: (previous) => readRecipesAddress({ ...previous, ...next }), replace: true })
  const browser = useRecipeBrowser(toRecipeSearch(address), show)
  const writes = useMenuWrites(id)
  const retained = new Map(session.recipes.map((recipe) => [recipe.recipe_id, recipe.servings]))
  // Validé (aux courses ou prêt), le menu se reprend sans proposer ni redemander.
  const short = session.state === 'menu' && session.retained_servings < session.target_servings

  // Le bouton touché disparaît avec la réponse : « + » devient la pastille « Retenue », « Une part de moins » à une part retire la
  // ligne. Le focus, perdu avec lui, va à son voisin ; posé ailleurs entre-temps, il y reste.
  const counter = useRef<HTMLParagraphElement>(null)
  const fewerButtons = useRef(new Map<string, HTMLButtonElement>())
  const arriving = useRef<string | null>(null)
  const leaving = useRef<{ recipeId: string; row: number } | null>(null)
  const markRef = (recipeId: string) => (mark: HTMLParagraphElement | null) => {
    if (mark === null || arriving.current !== recipeId) return
    arriving.current = null
    if (focusLost()) mark.focus()
  }
  const fewerRef = (recipeId: string) => (button: HTMLButtonElement | null) => {
    if (button === null) fewerButtons.current.delete(recipeId)
    else fewerButtons.current.set(recipeId, button)
  }
  useEffect(() => {
    const left = leaving.current
    if (left === null || session.recipes.some((recipe) => recipe.recipe_id === left.recipeId)) return
    leaving.current = null
    if (!focusLost()) return
    const neighbour = session.recipes[left.row] ?? session.recipes[left.row - 1]
    ;(neighbour === undefined ? counter.current : fewerButtons.current.get(neighbour.recipe_id))?.focus()
  }, [session.recipes])
  const retain = (recipeId: string) => {
    arriving.current = recipeId
    writes.retain(recipeId)
  }
  const changeServings = (recipeId: string, row: number, servings: number) => {
    if (servings < 1) leaving.current = { recipeId, row }
    writes.changeServings(recipeId, servings)
  }

  const said =
    writes.outcome === null
      ? (browser.failure ?? (browser.nothing !== null ? <StrongPhrase phrase={recipeTexts.nothing[browser.nothing]} /> : <Count retained={session.retained_servings} target={session.target_servings} />))
      : <MenuOutcomePhrase outcome={writes.outcome} />
  const worried = writes.outcome?.kind === 'failed' || browser.failure !== null

  const action = (recipe: RecipeItem) => {
    const servings = retained.get(recipe.id)
    if (servings !== undefined) {
      return (
        <p ref={markRef(recipe.id)} tabIndex={-1} className="pastille pastille--menthe max-w-full whitespace-normal">
          {texts.menu.retainedMark(servings)}
        </p>
      )
    }
    return (
      <Button
        size="petit"
        className={STEP}
        aria-label={texts.menu.add(recipe.title ?? recipeTexts.untitled)}
        busy={writes.pending.has(recipe.id)}
        onClick={() => retain(recipe.id)}
      >
        <Plus className="size-5" />
      </Button>
    )
  }

  return (
    <div className="@container">
      <div className={COLUMNS}>
        <div className={COLUMN}>
          <p ref={counter} tabIndex={-1} className="titre text-titre-m">
            {texts.menu.counter(session.retained_servings, session.target_servings)}
          </p>
          <div className="flex min-h-30 items-center gap-2">
            <Pot etat={worried ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
            <Bubble ref={saidRef} tabIndex={-1} announce className="min-w-0 flex-auto text-texte">
              {said}
            </Bubble>
          </div>
          {short && (
            <Link from="/cuisiner/session/$id/menu" to="." search={{ propose: true }} className="bouton bouton--blanc">
              {session.recipes.length === 0 ? texts.menu.propose : texts.menu.complete}
            </Link>
          )}
          <Button
            disabled={session.recipes.length === 0}
            busy={writes.confirming}
            onClick={() => writes.toShopping(short ? session.target_servings - session.retained_servings : 0)}
          >
            {texts.menu.toShopping}
          </Button>
          {session.recipes.length > 0 && (
            <ul aria-label={texts.menu.retained} className="flex flex-col gap-2">
              {session.recipes.map((recipe, row) => (
                <MenuRow
                  key={recipe.recipe_id}
                  recipe={recipe}
                  busy={writes.pending.has(recipe.recipe_id)}
                  fewerRef={fewerRef(recipe.recipe_id)}
                  change={(servings) => changeServings(recipe.recipe_id, row, servings)}
                />
              ))}
            </ul>
          )}
        </div>
        <div className={classes('@container', COLUMN)}>
          <RecipeControls browser={browser} />
          <RecipeGrid browser={browser} className={GRID} action={action} />
        </div>
      </div>
    </div>
  )
}

/** Ce qui manque à la cible, ou qu'elle est faite : au-dessus, pas d'alerte (§ 4.3). */
function Count({ retained, target }: { retained: number; target: number }) {
  if (retained < target) return <StrongPhrase phrase={texts.menu.under(target - retained)} />
  return <StrongPhrase phrase={retained === target ? texts.menu.reached(target) : texts.menu.over(retained)} />
}

/** Une recette retenue : ses parts, une de moins (sous une, elle quitte le menu) ou une de plus (20 au plus, qui le dit). */
function MenuRow({ recipe, busy, fewerRef, change }: { recipe: SessionRecipe; busy: boolean; fewerRef: Ref<HTMLButtonElement>; change: (servings: number) => void }) {
  const title = recipe.title ?? recipeTexts.untitled
  const moreOff = recipe.servings >= SERVINGS_MAX
  const limit = moreOff ? texts.menu.atMost(SERVINGS_MAX) : null
  const steps = useStepLimit(limit)
  return (
    <li className="bloc flex flex-col gap-1 px-4 py-3">
      <div ref={steps.row} onFocus={steps.onFocus} className="flex items-center gap-3">
        <p className="min-w-0 flex-auto titre text-texte break-words">{title}</p>
        <Button
          ref={fewerRef}
          size="petit"
          variant="blanc"
          className={STEP}
          aria-label={texts.menu.fewer(title)}
          aria-describedby={steps.describedBy}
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
          aria-describedby={steps.describedBy}
          busy={busy}
          disabled={moreOff}
          onClick={() => change(recipe.servings + 1)}
        >
          <Plus className="size-5" />
        </Button>
      </div>
      {limit !== null && (
        <p id={steps.noteId} className="text-note">
          {limit}
        </p>
      )}
      {recipe.recipe_servings !== null && isTooMany(recipe.servings, recipe.recipe_servings) && (
        <p className="text-note">
          <StrongPhrase phrase={texts.menu.tooMany} />
        </p>
      )}
    </li>
  )
}
