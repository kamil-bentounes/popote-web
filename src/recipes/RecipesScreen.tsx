import { getRouteApi, Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { QUERY_MAX_LENGTH, RECIPE_FILTERS, useRecipes, type RecipeFilter } from '../api/ressources/recipes'
import { phraseDErreur } from '../etats/phrase-erreur'
import { recipes as texts } from '../textes/recipes'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Field } from '../ui/Field'
import { Fleche } from '../ui/icones'
import { Ground } from '../ui/Ground'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { readRecipesAddress, toRecipeSearch } from './address'
import { RecipeTile } from './RecipeTile'

const route = getRouteApi('/_connecte/recettes/')

/** Une recherche par mot, pas une par lettre : elle part quand la personne a cessé de taper. */
const SETTLE_MS = 250
const PAGE_SIZE = 10
const GRID = 'grid grid-cols-2 gap-3 min-[600px]:grid-cols-3 min-[900px]:grid-cols-5'

/**
 * La liste des recettes (spec du monde Cuisiner, § 7.1) : la recherche et les filtres vivent dans l'adresse (revenir d'une fiche les
 * retrouve) ; l'API cherche, filtre, ordonne et pagine, l'écran montre ce qu'elle rend.
 */
export function RecipesScreen() {
  const address = route.useSearch()
  const navigate = route.useNavigate()
  const search = toRecipeSearch(address)
  const recipes = useRecipes(search)
  const [typed, setTyped] = useState(search.q)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(settle.current), [])

  // L'adresse est remplacée, pas empilée : « retour » quitte la liste au lieu de défaire un filtre après l'autre.
  const show = (next: { q?: string; filters?: readonly RecipeFilter[] }) =>
    void navigate({ search: (previous) => readRecipesAddress({ ...previous, ...next }), replace: true })

  const type = (value: string) => {
    setTyped(value)
    clearTimeout(settle.current)
    settle.current = setTimeout(() => show({ q: value }), SETTLE_MS)
  }
  const toggle = (filter: RecipeFilter) =>
    show({ filters: search.filters.includes(filter) ? search.filters.filter((other) => other !== filter) : [...search.filters, filter] })

  const items = recipes.data?.pages.flatMap((page) => page.items) ?? []
  const nothing = recipes.isSuccess && !recipes.isPlaceholderData && items.length === 0
  const failure = recipes.isFetchNextPageError ? phraseDErreur(recipes.error).phrase : null

  return (
    <Screen className="relative flex min-h-dvh flex-col overflow-hidden">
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
          <div className={classes('flex min-h-30 items-center gap-2', nothing || failure !== null ? undefined : 'sr-seul')}>
            <Pot etat={failure === null ? 'repos' : 'inquiet'} className="size-24 shrink-0" />
            <Bubble announce className="min-w-0 flex-auto text-texte">
              {failure ??
                (nothing && (
                  <>
                    <strong>{texts.nothing.strong}</strong>
                    {texts.nothing.after}
                  </>
                ))}
            </Bubble>
          </div>
          <Field
            type="search"
            label={texts.search}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={QUERY_MAX_LENGTH}
            value={typed}
            onChange={(event) => type(event.target.value)}
          />
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-seul">{texts.filtersLabel}</legend>
            {RECIPE_FILTERS.map((filter) => {
              const on = search.filters.includes(filter)
              return (
                <Button key={filter} variant={on ? 'jaune' : 'blanc'} size="petit" aria-pressed={on} onClick={() => toggle(filter)}>
                  {texts.filters[filter]}
                </Button>
              )
            })}
            {search.filters.length > 0 && (
              <button type="button" className="lien" onClick={() => show({ filters: [] })}>
                {texts.clearFilters}
              </button>
            )}
          </fieldset>
        </div>
      </div>
      <div className="relative flex-auto">
        <Ground className="top-0" />
        <div className="relative mx-auto flex max-w-300 flex-col gap-3 px-4 pt-6 pb-8">
          {recipes.isPending ? (
            <div aria-hidden="true" className={GRID}>
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="squelette aspect-3/4" />
              ))}
            </div>
          ) : (
            items.length > 0 && (
              <ul
                aria-label={texts.heading}
                aria-busy={recipes.isPlaceholderData || undefined}
                className={classes(GRID, recipes.isPlaceholderData && 'opacity-60')}
              >
                {items.map((recipe, index) => (
                  <RecipeTile key={recipe.id} recipe={recipe} rank={index % PAGE_SIZE} />
                ))}
              </ul>
            )
          )}
          {recipes.hasNextPage && !recipes.isPlaceholderData && (
            <Button
              variant="blanc"
              busy={recipes.isFetchingNextPage}
              onClick={() => void recipes.fetchNextPage()}
              className="min-[900px]:w-auto min-[900px]:self-center min-[900px]:px-12"
            >
              {texts.more}
            </Button>
          )}
        </div>
      </div>
    </Screen>
  )
}
