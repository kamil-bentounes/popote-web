import type { QueryClient } from '@tanstack/react-query'
import { createRouter, type RouterHistory } from '@tanstack/react-router'
import { Chargement } from './etats/Chargement'
import { ErreurRoute } from './etats/ErreurRoute'
import { NonTrouvee } from './etats/NonTrouvee'
import type { FreezeFree } from './fridge/dish/useGestureChoice'
import type { InventionMemory } from './recipes/useInvention'
import { routeTree } from './routeTree.gen'

/** Les réglages communs, partagés avec les tests (qui montent d'autres arbres de routes). */
export const optionsDuRouteur = {
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  // Un premier chargement ou une navigation sous 400 ms ne montre rien ; au-delà, l'écran d'attente reste 400 ms au moins.
  // Exception : « Réessayer » invalide une route en erreur, et le routeur montre alors l'attente aussitôt (délai nul) : voir `routes.test.tsx`.
  defaultPendingMs: 400,
  defaultPendingMinMs: 400,
  defaultPendingComponent: Chargement,
  defaultErrorComponent: ErreurRoute,
  defaultNotFoundComponent: NonTrouvee,
} as const

interface OptionsRouteur {
  queryClient: QueryClient
  /** Pour les tests : un historique en mémoire. */
  history?: RouterHistory
}

export function creeRouteur({ queryClient, history }: OptionsRouteur) {
  return createRouter({
    ...optionsDuRouteur,
    routeTree,
    history,
    context: { queryClient },
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof creeRouteur>
  }
}

declare module '@tanstack/history' {
  interface HistoryState {
    /** « Tout valider » vient de ranger les opérations du soir : l'écran Budget le fête (spec du monde Budget, § 8). */
    sorted?: boolean
    /** Le responsable vient de retirer l'autre personne : la bulle du foyer le dit (spec « Entrer », § 4.10). */
    removedMember?: { firstName: string | null }
    /** La fiche d'un plat s'est ouverte depuis sa carte, au frigo : la fermer revient en arrière. */
    fromFridge?: boolean
    /** La fiche d'un plat s'est ouverte par « Congèle-les » de la semaine : elle commence à « Congeler » ses parts libres. */
    freezeFree?: FreezeFree
    /** Le détail d'un jour s'est ouvert depuis la semaine : sur PC, refermer son panneau revient en arrière. */
    fromWeek?: boolean
    /** « Inventer une recette » s'est ouvert depuis la liste des recettes : son retour y revient, recherche et filtres compris. */
    fromRecipes?: boolean
    /** « Oui, place-les » vient d'être dit à la fin du rangement : la semaine propose le placement sans reposer la question. */
    placePortions?: boolean
    /** « Prévoir ce repas » au détail d'un jour à venir : la semaine ouvre la feuille de ce repas, pour ce membre. */
    planMeal?: { day: string; meal: 'lunch' | 'dinner'; personId: string }
    /** La feuille ouverte sur l'écran (ou le choix d'un déplacement), que le retour arrière ferme (`useBackCloses`). */
    sheet?:
      | 'meal'
      | 'weekMenu'
      | 'catchUp'
      | 'product'
      | 'line'
      | 'move'
      | 'shoppingLine'
      | 'newItem'
      | 'atHome'
      | 'notFound'
      | 'finishShopping'
      | 'removeRecipe'
      | 'receiptLine'
      | 'session'
      | 'menuOpen'
      | 'menuTalk'
      | 'guest'
      | 'places'
      | 'timeline'
      | 'kitchenActions'
      | 'customTimer'
      | 'help'
      | 'trouble'
      | 'dressingSplit'
      | 'end'
      | 'addRecipe'
      | 'whichMenu'
      | 'recipeRemoval'
    /** Ce que l'invention, puis chaque ajustement, ont dit de la recette du brouillon : sa demande (« Autre idée »), quoi acheter. */
    invention?: InventionMemory
  }
}
