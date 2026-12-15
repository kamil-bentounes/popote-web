import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import {
  changeRecipeServings,
  confirmRetainedMenu,
  removeRecipe,
  rereadCooking,
  retainRecipe,
  sessionOptions,
  type CookingSession,
} from '../api/ressources/cooking'
import type { ConfirmedMenu } from '../api/ressources/menu-proposal'
import { recipeSheetOptions, rereadRecipes, SERVINGS_MAX } from '../api/ressources/recipes'
import { delaiDeReprise, reessaie } from '../api/reprises'

/** Au plus 8 recettes dans une session (§ 4.3) : l'API refuse la neuvième (`409 trop_de_recettes`). */
export const RECIPES_MAX = 8

/**
 * Ce que Popote dit du dernier appui. Sous la cible, « On passe aux courses » demande d'abord s'il faut compléter (`short`). Sinon,
 * pourquoi le menu n'a pas changé : la recette n'écrit pas ses parts, elle est « Plus jamais », le menu est plein, il a changé ou
 * s'est vidé sur l'autre téléphone (`412`, `409 menu_vide` : il se relit), la cuisine a commencé (`409`, l'écran mène à sa nouvelle
 * étape), ou une panne.
 */
export type MenuOutcome =
  | { kind: 'no_servings' | 'never' | 'too_many_recipes' | 'stale' | 'too_late' }
  | { kind: 'short'; missing: number }
  | { kind: 'failed'; error: Error }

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
  menu_vide: { kind: 'stale' },
}

/**
 * Pourquoi la session `id` n'a pas pris l'écriture, relue quand le refus dit qu'elle a changé. `already` : la recette y est déjà
 * (retenue sur l'autre téléphone, ou une réponse perdue).
 */
export function menuRefusal(queryClient: QueryClient, id: string, error: Error): MenuOutcome | { kind: 'already' } {
  if (!(error instanceof ErreurApi)) return { kind: 'failed', error }
  if (error.status === 404 || error.status === 409 || error.status === 412) void rereadCooking(queryClient, id)
  const known = error.code === undefined ? undefined : OUTCOME_OF_CODE[error.code]
  if (known !== undefined) return known
  if (error.code === 'recette_deja_retenue') return { kind: 'already' }
  // Une recette supprimée, ou retirée du menu sur l'autre téléphone : la liste et le menu se relisent.
  if (error.status === 404) void rereadRecipes(queryClient)
  if (error.status === 404 || error.status === 412) return { kind: 'stale' }
  return { kind: 'failed', error }
}

/**
 * Retenir une recette au menu, changer ses parts, la retirer, puis le valider (« On passe aux courses »). Les écritures d'une session
 * partent l'une après l'autre ; une recette en cours d'envoi n'en reçoit pas d'autre, les autres restent libres. La version se lit au
 * départ de l'envoi, pas à l'appui : une écriture en file part sur ce que la précédente a posé. Les parts d'une recette retenue sont
 * celles qu'elle écrit, 20 au plus. Rien ne change à l'écran avant la réponse.
 */
export function useMenuWrites(id: string) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [outcome, setOutcome] = useState<MenuOutcome | null>(null)
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set())
  // Le même ensemble, posé avant tout rendu : un second appui aussitôt après ne part pas.
  const sending = useRef(new Set<string>())
  // De même pour la validation ; validé, le menu le garde jusqu'à l'étape suivante.
  const confirming = useRef(false)

  const settle = (recipeId: string) => {
    sending.current.delete(recipeId)
    setPending(new Set(sending.current))
  }

  const refused = (error: Error) => {
    const outcome = menuRefusal(queryClient, id, error)
    // Retenue entre-temps : le menu relu la montre, il n'y a rien à dire.
    if (outcome.kind !== 'already') setOutcome(outcome)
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
      refused(error)
    },
  })

  const confirmation = useMutation<ConfirmedMenu, Error, string>({
    scope: { id: `session-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: async (gesture) => {
      const { version } = await queryClient.ensureQueryData(sessionOptions(id))
      return confirmRetainedMenu(id, version, gesture)
    },
    // Le menu reste ouvert jusqu'à « C'est parti ! » : l'écran ne quitte pas l'étape de lui-même, il mène aux courses, ou au plan
    // quand rien n'est à acheter. Le plan attend la session relue, sinon il la croirait encore au menu.
    onSuccess: async ({ state }) => {
      await rereadCooking(queryClient, id)
      if (state === 'shopping') return navigate({ to: '/courses' })
      return navigate({ to: '/cuisiner/session/$id/plan', params: { id } })
    },
    onError: (error) => {
      confirming.current = false
      refused(error)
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
    /**
     * « On passe aux courses » (§ 6.3) : à `missing` parts de la cible, Popote demande d'abord s'il faut compléter ; redit sans rien
     * changer entre-temps, le menu retenu est validé tel quel. Le geste se tire à l'appui : ses reprises rejouent la même validation.
     */
    toShopping: (missing: number) => {
      if (confirming.current) return
      if (missing > 0 && outcome?.kind !== 'short') return setOutcome({ kind: 'short', missing })
      confirming.current = true
      setOutcome(null)
      confirmation.mutate(crypto.randomUUID())
    },
    pending,
    confirming: confirmation.isPending,
    outcome,
  }
}
