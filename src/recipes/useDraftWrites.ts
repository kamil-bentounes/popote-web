import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { draftOptions, type DraftAnswer, type DraftEdit } from '../api/ressources/recipe-drafts'
import { answerQuestion, editDraft, keepDraft } from '../api/ressources/recipe-readings'
import { rereadRecipes, rereadSheets } from '../api/ressources/recipes'

/**
 * Ce que l'écran dit après une écriture : le brouillon avait bougé (une autre réponse, l'autre cuisinier, une lecture plus récente)
 * et il est relu, ou une panne. Une correction se refuse aussi : sa recette a changé depuis l'ouverture (`recipe_changed`), une
 * session la cuisine (`cooking`), ou le foyer a déjà corrigé cette recette du catalogue (`replaced`, vers sa copie).
 */
export type DraftWriteOutcome =
  { kind: 'moved' | 'recipe_changed' | 'cooking' } | { kind: 'replaced'; recipeId: string } | { kind: 'failed'; error: Error }

/** Les refus qui disent que l'écran montrait un brouillon que l'API n'a plus : on le relit, il montre où on en est. */
const MOVED = new Set(['question_changee', 'questions_restantes', 'brouillon_incomplet', 'etape_a_verifier', 'brouillon_non_lu'])
const isMoved = (error: Error) =>
  error instanceof ErreurApi && (error.status === 412 || (error.status === 409 && MOVED.has(error.code ?? '')))

/**
 * Répondre aux questions de Popote, corriger le brouillon et garder la recette (spec § 8.3, § 8.4). Rien ne change à l'écran avant
 * la réponse de l'API ; un second appui pendant l'envoi ne part pas. Une reprise après une réponse perdue garde la clé de l'appui :
 * l'API ne répond, ne corrige ni ne garde deux fois.
 */
export function useDraftWrites(id: string, { onAnswered }: { onAnswered: () => void }) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<DraftWriteOutcome | null>(null)
  const [keptRecipe, setKeptRecipe] = useState<string | null>(null)
  // Posé au premier appui, avant tout rendu : un second appui aussitôt après ne part pas.
  const sending = useRef(false)
  const { queryKey } = draftOptions(id)
  const reread = () => queryClient.invalidateQueries({ queryKey })

  const failed = async (error: Error) => {
    // Gardé par l'autre cuisinier entre-temps : relu, le brouillon mène à sa recette.
    if (error instanceof ErreurApi && error.status === 409 && error.code === 'brouillon_garde') return reread()
    if (error instanceof ErreurApi && error.status === 409) {
      if (error.code === 'recette_modifiee') return setOutcome({ kind: 'recipe_changed' })
      if (error.code === 'recette_en_cuisine') return setOutcome({ kind: 'cooking' })
      if (error.code === 'recette_deja_remplacee' && error.existingId !== undefined)
        return setOutcome({ kind: 'replaced', recipeId: error.existingId })
    }
    if (!isMoved(error)) return setOutcome({ kind: 'failed', error })
    setOutcome({ kind: 'moved' })
    await reread()
  }

  const answer = useMutation<unknown, Error, { questionId: string; answer: DraftAnswer; key: CleIdempotence }>({
    scope: { id: `brouillon-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ questionId, answer, key }) => answerQuestion(id, questionId, answer, key),
    onSettled: () => {
      sending.current = false
    },
    // L'envoi reste en cours jusqu'au brouillon relu : la question suivante remplace la réponse, sans un instant de l'ancienne.
    onSuccess: async () => {
      await reread()
      onAnswered()
    },
    onError: failed,
  })

  const keep = useMutation<{ recipe_id: string }, Error, { version: number; force: boolean; key: CleIdempotence }>({
    scope: { id: `brouillon-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ version, force, key }) => keepDraft(id, version, force, key),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: ({ recipe_id }) => {
      // Relu maintenant, le brouillon gardé mènerait aussitôt à sa recette : le tampon n'aurait pas le temps de se poser.
      void queryClient.invalidateQueries({ queryKey, refetchType: 'none' })
      void rereadRecipes(queryClient)
      // Une correction gardée change la recette, ou en fait la copie : une fiche déjà lue montrerait l'ancienne.
      void rereadSheets(queryClient)
      setKeptRecipe(recipe_id)
    },
    onError: failed,
  })

  const edit = useMutation<unknown, Error, { version: number; edit: DraftEdit; key: CleIdempotence }>({
    scope: { id: `brouillon-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ version, edit, key }) => editDraft(id, version, edit, key),
    onSettled: () => {
      sending.current = false
    },
    // Comme une réponse : l'envoi reste en cours jusqu'au brouillon relu, qui montre la correction et ses valeurs recalculées.
    onSuccess: reread,
    onError: failed,
  })

  const start = () => {
    if (sending.current) return false
    sending.current = true
    setOutcome(null)
    return true
  }

  return {
    answer: (questionId: string, value: DraftAnswer) => {
      if (start()) answer.mutate({ questionId, answer: value, key: nouvelleCle() })
    },
    keep: (version: number, force: boolean) => {
      if (start()) keep.mutate({ version, force, key: nouvelleCle() })
    },
    /** Rend faux quand une écriture est déjà en cours : la correction ne part pas. */
    edit: (version: number, next: DraftEdit) => {
      if (!start()) return false
      edit.mutate({ version, edit: next, key: nouvelleCle() })
      return true
    },
    busy: answer.isPending || keep.isPending || edit.isPending,
    outcome,
    keptRecipe,
  }
}
