import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import {
  changeRecipeServings,
  removeRecipe,
  rereadCooking,
  retainRecipe,
  sessionOptions,
  type CookingSession,
} from '../api/ressources/cooking'
import { recipeSheetOptions, rereadRecipes, SERVINGS_MAX } from '../api/ressources/recipes'
import { delaiDeReprise, reessaie } from '../api/reprises'

/** Au plus 8 recettes dans une session (§ 4.3) : l'API refuse la neuvième (`409 trop_de_recettes`). */
export const RECIPES_MAX = 8

/**
 * Pourquoi le menu n'a pas changé : la recette n'écrit pas ses parts, elle est « Plus jamais », le menu est plein, il a changé sur
 * l'autre téléphone (`412`, il se relit), la cuisine a commencé (`409`, l'écran mène à sa nouvelle étape), ou une panne.
 */
export type MenuOutcome = { kind: 'no_servings' | 'never' | 'too_many_recipes' | 'stale' | 'too_late' } | { kind: 'failed'; error: Error }

type MenuWrite =
  | { kind: 'retain'; recipeId: string; key: CleIdempotence }
  | { kind: 'servings'; recipeId: string; servings: number; key: CleIdempotence }
  | { kind: 'remove'; recipeId: string }

/** La fiche ne dit pas pour combien de parts la recette est écrite : rien ne part, Popote le demande. */
class UnwrittenServings extends Error {}

const OUTCOME_OF_CODE: Partial<Record<string, MenuOutcome>> = {
  recette_sans_parts: { kind: 'no_servings' },
  recette_ecartee: { kind: 'never' },
  trop_de_recettes: { kind: 'too_many_recipes' },
  session_etat_incompatible: { kind: 'too_late' },
}

/**
 * Retenir une recette au menu, changer ses parts, la retirer. Les écritures d'une session partent l'une après l'autre ; une recette
 * en cours d'envoi n'en reçoit pas d'autre, les autres restent libres. La version se lit au départ de l'envoi, pas à l'appui : une
 * écriture en file part sur ce que la précédente a posé. Les parts d'une recette retenue sont celles qu'elle écrit, 20 au plus. Rien
 * ne change à l'écran avant la réponse.
 */
export function useMenuWrites(id: string) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<MenuOutcome | null>(null)
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  // Le même ensemble, posé avant tout rendu : un second appui aussitôt après ne part pas.
  const sending = useRef(new Set<string>())

  const settle = (recipeId: string) => {
    sending.current.delete(recipeId)
    setPending(new Set(sending.current))
  }

  const mutation = useMutation<CookingSession, Error, MenuWrite>({
    scope: { id: `session-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: async (write) => {
      if (write.kind === 'retain') {
        const sheet = await queryClient.fetchQuery(recipeSheetOptions(write.recipeId, undefined))
        if (sheet.recipe_servings === null) throw new UnwrittenServings()
        return retainRecipe(id, write.recipeId, Math.min(sheet.recipe_servings, SERVINGS_MAX), write.key)
      }
      const { version } = await queryClient.ensureQueryData(sessionOptions(id))
      return write.kind === 'servings'
        ? changeRecipeServings(id, write.recipeId, write.servings, version, write.key)
        : removeRecipe(id, write.recipeId, version)
    },
    onSuccess: (session, { recipeId }) => {
      queryClient.setQueryData(sessionOptions(id).queryKey, session)
      void rereadCooking(queryClient, id)
      settle(recipeId)
    },
    onError: (error, { recipeId }) => {
      settle(recipeId)
      if (error instanceof UnwrittenServings) return setOutcome({ kind: 'no_servings' })
      if (!(error instanceof ErreurApi)) return setOutcome({ kind: 'failed', error })
      if (error.status === 404 || error.status === 409 || error.status === 412) void rereadCooking(queryClient, id)
      const known = error.code === undefined ? undefined : OUTCOME_OF_CODE[error.code]
      if (known !== undefined) return setOutcome(known)
      // Retenue entre-temps (l'autre téléphone, une réponse perdue) : le menu relu la montre, il n'y a rien à dire.
      if (error.code === 'recette_deja_retenue') return
      // Une recette supprimée, ou retirée du menu sur l'autre téléphone : la liste et le menu se relisent.
      if (error.status === 404) void rereadRecipes(queryClient)
      if (error.status === 404 || error.status === 412) return setOutcome({ kind: 'stale' })
      setOutcome({ kind: 'failed', error })
    },
  })

  const send = (write: MenuWrite) => {
    if (sending.current.has(write.recipeId)) return
    sending.current.add(write.recipeId)
    setPending(new Set(sending.current))
    setOutcome(null)
    mutation.mutate(write)
  }

  return {
    retain: (recipeId: string) => send({ kind: 'retain', recipeId, key: nouvelleCle() }),
    /** Une part de plus ou de moins ; sous une part, la recette quitte le menu. */
    changeServings: (recipeId: string, servings: number) =>
      send(servings < 1 ? { kind: 'remove', recipeId } : { kind: 'servings', recipeId, servings, key: nouvelleCle() }),
    pending,
    outcome,
  }
}
