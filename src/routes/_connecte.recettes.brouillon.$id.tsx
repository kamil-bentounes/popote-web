import { createFileRoute, notFound } from '@tanstack/react-router'
import { draftOptions } from '../api/ressources/recipe-drafts'
import { RECIPE_ID } from '../recipes/address'
import { DraftRouteError } from '../recipes/DraftRouteError'
import { RecipeDraftScreen } from '../recipes/RecipeDraftScreen'
import { navigation } from '../textes/navigation'

export const Route = createFileRoute('/_connecte/recettes/brouillon/$id')({
  // Une adresse qui ne nomme pas un brouillon n'est pas demandée à l'API.
  beforeLoad: ({ params }) => {
    if (!RECIPE_ID.test(params.id)) throw notFound()
  },
  // « Autre idée » ouvre un autre brouillon à la même route : son écran repart de zéro, sans ce que disait le précédent.
  remountDeps: ({ params }) => params.id,
  loader: ({ context, params }) => context.queryClient.ensureQueryData(draftOptions(params.id)),
  component: RecipeDraftScreen,
  head: () => ({ meta: [{ title: navigation.titreBrouillon }] }),
  errorComponent: DraftRouteError,
})
