import { getRouteApi, Link } from '@tanstack/react-router'
import { StrongPhrase } from '../budget/StrongPhrase'
import { recipes as texts } from '../textes/recipes'
import { usePopoteResting } from '../today/usePopoteView'
import { Bubble } from '../ui/Bubble'
import { classes } from '../ui/classes'
import { Fleche } from '../ui/icones'
import { Ground } from '../ui/Ground'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { readRecipesAddress, toRecipeSearch } from './address'
import { RecipeControls, RecipeGrid } from './RecipeBrowser'
import { useRecipeBrowser, type ShowRecipes } from './useRecipeBrowser'

const route = getRouteApi('/_connecte/recettes/')

const GRID = 'grid grid-cols-2 gap-3 min-[600px]:grid-cols-3 min-[900px]:grid-cols-5'

/**
 * La liste des recettes (spec du monde Cuisiner, § 7.1) : la recherche et les filtres vivent dans l'adresse (revenir d'une fiche les
 * retrouve) ; l'API cherche, filtre, ordonne et pagine, l'écran montre ce qu'elle rend.
 */
export function RecipesScreen() {
  const address = route.useSearch()
  const navigate = route.useNavigate()
  // L'adresse est remplacée, pas empilée : « retour » quitte la liste au lieu de défaire un filtre après l'autre.
  const show: ShowRecipes = (next) => void navigate({ search: (previous) => readRecipesAddress({ ...previous, ...next }), replace: true })
  const browser = useRecipeBrowser(toRecipeSearch(address), show)
  const { nothing, failure } = browser
  // Popote au repos n'invente plus (P9) : une liste vide ne le propose pas. Seule une liste vide a besoin de le savoir.
  const resting = usePopoteResting(nothing !== null)
  const said = resting ? texts.nothingResting : texts.nothing

  return (
    <Screen className="relative flex min-h-dvh flex-col overflow-clip">
      <div className="relative">
        {/* Le haut varie (la bulle, les lignes de filtres) : le soleil se pose sur le sol, pas en haut de l'écran. */}
        <Sun className="top-[calc(100%-12.5rem)]" />
        <div className="relative z-10 mx-auto flex w-full max-w-300 flex-col gap-3 px-4 pt-4 pb-7">
          <header className="flex items-center gap-2">
            <Link
              to="/cuisiner"
              aria-label={texts.backToWorld}
              className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit"
            >
              <Fleche className="size-5 rotate-180" />
            </Link>
            <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{texts.heading}</h1>
          </header>
          {/* Toujours montée, vide tant que Popote n'a rien à dire : une région annoncée doit exister avant son texte. */}
          <div className={classes('flex min-h-30 items-center gap-2', nothing !== null || failure !== null ? undefined : 'sr-seul')}>
            <Pot etat={failure === null ? 'repos' : 'inquiet'} className="size-24 shrink-0" />
            <Bubble announce className="min-w-0 flex-auto text-texte">
              {failure ?? (nothing !== null && <StrongPhrase phrase={said[nothing]} />)}
            </Bubble>
          </div>
          <RecipeControls browser={browser} />
        </div>
      </div>
      <div className="relative flex-auto">
        <Ground className="top-0" />
        <div className="relative mx-auto flex max-w-300 flex-col gap-3 px-4 pt-6 pb-8">
          <RecipeGrid browser={browser} className={GRID} />
          {/* Une liste vide mène là où Popote le propose : ajouter la première recette (s'il n'y en a aucune), ou en inventer une. */}
          {nothing !== null && (nothing === 'none' || !resting) && (
            <div className="flex flex-col gap-3 min-[600px]:flex-row min-[600px]:self-center">
              {nothing === 'none' && (
                <Link to="/recettes/ajouter" className="bouton min-[600px]:px-12">
                  {texts.add}
                </Link>
              )}
              {!resting && (
                <Link to="/recettes/inventer" state={{ fromRecipes: true }} className="bouton bouton--blanc min-[600px]:px-12">
                  {texts.invent}
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </Screen>
  )
}
