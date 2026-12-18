import { useEffect, useRef, type ReactNode } from 'react'
import { QUERY_MAX_LENGTH, RECIPE_FILTERS, type RecipeFilter, type RecipeItem } from '../api/ressources/recipes'
import { recipes as texts } from '../textes/recipes'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { Field } from '../ui/Field'
import { RecipeTile } from './RecipeTile'
import { PAGE_SIZE, type RecipeBrowser } from './useRecipeBrowser'

/** Le champ de recherche et les filtres, qui se cumulent ; « Tout effacer » quand un filtre est posé. */
export function RecipeControls({ browser: { search, show, typed, type } }: { browser: RecipeBrowser }) {
  const filters = useRef<HTMLFieldSetElement>(null)
  const toggle = (filter: RecipeFilter) =>
    show({ filters: search.filters.includes(filter) ? search.filters.filter((other) => other !== filter) : [...search.filters, filter] })

  return (
    <>
      <Field
        type="search"
        label={texts.search}
        autoComplete="off"
        enterKeyHint="search"
        maxLength={QUERY_MAX_LENGTH}
        value={typed}
        onChange={(event) => type(event.target.value)}
      />
      <fieldset ref={filters} className="flex flex-wrap gap-2">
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
          <button
            type="button"
            className="lien"
            onClick={() => {
              show({ filters: [] })
              // Le bouton disparaît avec les filtres : le focus, sinon perdu sur la page, revient au premier.
              filters.current?.querySelector('button')?.focus()
            }}
          >
            {texts.clearFilters}
          </button>
        )}
      </fieldset>
    </>
  )
}

/**
 * Les vignettes, dix par page, et « Voir la suite » (l'API ne dit pas combien il en reste) ; `action` pose ce que la vignette porte
 * en plus (« + » au menu).
 */
export function RecipeGrid({
  browser: { recipes, items, waiting },
  className,
  action,
}: {
  browser: RecipeBrowser
  className: string
  action?: (recipe: RecipeItem) => ReactNode
}) {
  const list = useRef<HTMLUListElement>(null)
  // À la dernière page, le bouton disparaît et le focus tomberait sur la page : il passe donc à la première vignette ajoutée, mais
  // seulement dans la liste où la suite a été demandée (une autre recherche ou un autre filtre l'oublie).
  const firstPage = recipes.data?.pages[0]
  const awaited = useRef<{ firstPage: typeof firstPage; rank: number } | null>(null)
  useEffect(() => {
    const target = awaited.current
    if (target === null || recipes.isPlaceholderData) return
    if (firstPage !== target.firstPage) {
      awaited.current = null
      return
    }
    if (items.length <= target.rank) return
    awaited.current = null
    list.current?.children[target.rank]?.querySelector('a')?.focus()
  }, [firstPage, items.length, recipes.isPlaceholderData])

  const showMore = () => {
    awaited.current = { firstPage, rank: items.length }
    void recipes.fetchNextPage()
  }

  return (
    <>
      {waiting ? (
        <p className="text-texte">{texts.offline}</p>
      ) : recipes.isPending ? (
        <div aria-hidden="true" className={className}>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="squelette aspect-3/4" />
          ))}
        </div>
      ) : (
        items.length > 0 && (
          <ul
            ref={list}
            aria-label={texts.heading}
            aria-busy={recipes.isPlaceholderData || undefined}
            className={classes(className, recipes.isPlaceholderData && 'opacity-60')}
          >
            {items.map((recipe, index) => (
              <RecipeTile key={recipe.id} recipe={recipe} rank={index % PAGE_SIZE}>
                {action?.(recipe)}
              </RecipeTile>
            ))}
          </ul>
        )
      )}
      {recipes.hasNextPage && !recipes.isPlaceholderData && (
        <Button
          variant="blanc"
          busy={recipes.isFetchingNextPage}
          onClick={showMore}
          className="min-[900px]:w-auto min-[900px]:self-center min-[900px]:px-12"
        >
          {texts.more}
        </Button>
      )}
    </>
  )
}
