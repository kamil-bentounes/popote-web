import type { RecipeFilter } from '../api/ressources/recipes'

// Les textes de la liste des recettes (spec du monde Cuisiner, § 7.1), au mot près.
const plurals = new Intl.PluralRules('fr')

export const recipes = {
  heading: 'Les recettes',
  // Jusqu'à l'entrée du monde (`/cuisiner`, M1 du plan), la liste s'ouvre depuis l'accueil et y revient.
  backHome: 'Retour à l’accueil',
  search: 'Cherche une recette, un ingrédient',
  filtersLabel: 'Filtres',
  filters: {
    quick: 'Rapide',
    protein: 'Protéiné',
    freezable: 'Se congèle',
    with_fridge: 'Avec mon frigo',
    never_cooked: 'Jamais essayée',
    liked: 'On aime',
    mine: 'Mes recettes',
  } satisfies Record<RecipeFilter, string>,
  clearFilters: 'Tout effacer',
  untitled: 'Sans titre',
  forYou: (duration: string) => `${duration} pour toi`,
  missing: (count: number) =>
    count === 0 ? 'tout est là' : `il manque ${count} ${plurals.select(count) === 'one' ? 'ingrédient' : 'ingrédients'}`,
  more: 'Les 10 suivantes',
  nothing: { strong: 'Rien ne correspond.', after: ' Enlève un filtre, ou demande-moi d’inventer.' },
} as const
