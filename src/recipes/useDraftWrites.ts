import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { delaiDeReprise, reessaie } from '../api/reprises'
import {
  draftOptions,
  type DraftAnswer,
  type DraftChange,
  type DraftEdit,
  type DraftPart,
  type SplitMode,
} from '../api/ressources/recipe-drafts'
import { adjustDraft, answerQuestion, editDraft, inventRecipe, keepDraft, splitDraft } from '../api/ressources/recipe-readings'
import { rereadRecipes, rereadSheets } from '../api/ressources/recipes'
import { fix, type FixFailure, type Said } from '../textes/recipe-drafts'
import { commonFailure } from './commonFailure'
import {
  answered,
  inventionBody,
  isUncertain,
  remembered,
  useRetryIdentity,
  type InventionMemory,
  type InventionRequest,
} from './useInvention'

/**
 * Ce que l'écran dit après une écriture : le brouillon avait bougé (une autre réponse, l'autre cuisinier, une lecture plus récente)
 * et il est relu, ou une panne. Une correction se refuse aussi : sa recette a changé depuis l'ouverture (`recipe_changed`), une
 * session la cuisine (`cooking`), le foyer a déjà corrigé cette recette du catalogue (`replaced`, vers sa copie), ou elle a été
 * supprimée (`recipe_deleted` : la correction se garde comme une nouvelle recette, avec le même `force`). Une phrase a
 * réécrit la recette (`adjusted` : la phrase, la version qui en est née et ce qui a changé, que l'écran éclaire), ou n'a pas abouti
 * (`not_adjusted`) ; « Autre idée » n'a pas inventé (`not_invented`). Les recettes d'un même texte ont été séparées (`separated`) :
 * la première reste dans ce brouillon, chacune des autres a le sien.
 */
export type DraftWriteOutcome =
  | { kind: 'moved' | 'recipe_changed' | 'cooking' }
  | { kind: 'replaced'; recipeId: string }
  | { kind: 'recipe_deleted'; force: boolean }
  | { kind: 'failed' | 'not_adjusted' | 'not_invented'; error: Error }
  | { kind: 'adjusted'; phrase: string; version: number; changes: readonly DraftChange[] }
  | { kind: 'separated'; others: readonly SeparatedDraft[] }

/** Une recette séparée du texte, dans son propre brouillon. */
export interface SeparatedDraft {
  id: string
  title: string
}

interface DraftWriteEvents {
  /** Une réponse ou un choix a fait avancer le brouillon, relu, ou « Garder » est refusé : l'écran mène à la suite, ou au refus. */
  onMovedOn: () => void
  /** Une phrase a réécrit la recette ; inventée, ce qu'il faut acheter et la note d'allergies ont pu changer. */
  onAdjusted?: (result: Pick<InventionMemory, 'toBuy' | 'allergiesUnknown'>) => void
  /** « Autre idée » a inventé une autre recette, dans un autre brouillon. */
  onInvented?: (draftId: string, memory: InventionMemory) => void
  /** La recette est gardée, sous cet identifiant. */
  onKept?: (recipeId: string) => void
}

/** Les refus qui disent que l'écran montrait un brouillon que l'API n'a plus : on le relit, il montre où on en est. */
const MOVED = new Set([
  'question_changee',
  'questions_restantes',
  'brouillon_incomplet',
  'etape_a_verifier',
  'brouillon_non_lu',
  // Les recettes du texte ont déjà eu leur choix, par l'autre cuisinier.
  'une_seule_recette',
])
const isMoved = (error: Error) =>
  error instanceof ErreurApi && (error.status === 412 || (error.status === 409 && MOVED.has(error.code ?? '')))

/**
 * Répondre aux questions de Popote, garder ensemble ou séparer les recettes d'un même texte, corriger le brouillon et garder la
 * recette (spec § 8.3, § 8.4) ; ajuster en une phrase une recette inventée, ou en demander une autre (§ 8.5). Rien ne change à l'écran avant la réponse de l'API ; un second appui pendant
 * l'envoi ne part pas. Une reprise après une réponse perdue garde la clé de l'appui : l'API ne répond, ne corrige ni ne garde deux
 * fois. Un ajustement ou une invention, qui attendent le modèle, ne se reprennent pas seuls : le redemander après une coupure garde
 * leur identifiant, que l'API rejoue.
 */
export function useDraftWrites(id: string, { onMovedOn, onAdjusted, onInvented, onKept }: DraftWriteEvents) {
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
      onMovedOn()
    },
    onError: failed,
  })

  const split = useMutation({
    scope: { id: `brouillon-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ version, mode, key }: { version: number; mode: SplitMode; parts: readonly DraftPart[]; key: CleIdempotence }) =>
      splitDraft(id, version, mode, key),
    onSettled: () => {
      sending.current = false
    },
    // L'API rend ce brouillon, puis un brouillon par autre recette, dans l'ordre du texte : celui de ses recettes.
    onSuccess: async ({ drafts }, { mode, parts }) => {
      await reread()
      if (mode === 'apart') {
        const others = parts.slice(1).flatMap(({ title }, index) => {
          const draft = drafts[index + 1]
          return draft === undefined ? [] : [{ id: draft.id, title }]
        })
        setOutcome({ kind: 'separated', others })
      }
      onMovedOn()
    },
    onError: failed,
  })

  const keep = useMutation<{ recipe_id: string }, Error, { version: number; force: boolean; asNew: boolean; key: CleIdempotence }>({
    scope: { id: `brouillon-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ version, force, asNew, key }) => keepDraft(id, version, force, asNew, key),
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
      onKept?.(recipe_id)
    },
    // « Garder » est au bas de la page, et Popote dit le refus tout en haut : sans y mener, il ne se verrait pas.
    onError: async (error, { force }) => {
      if (error instanceof ErreurApi && error.status === 409 && error.code === 'recette_supprimee')
        setOutcome({ kind: 'recipe_deleted', force })
      else await failed(error)
      onMovedOn()
    },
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

  const adjustment = useRetryIdentity()
  const adjust = useMutation({
    scope: { id: `brouillon-${id}` },
    mutationFn: ({ version, phrase, adjustmentId }: { version: number; phrase: string; adjustmentId: string }) =>
      adjustDraft(id, version, adjustmentId, phrase),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: async ({ version, to_buy, allergy_notice, changes }, { phrase }) => {
      await reread()
      setOutcome({ kind: 'adjusted', phrase, version, changes })
      onAdjusted?.(answered({ to_buy, allergy_notice }))
    },
    onError: (error) => {
      adjustment.failed(error)
      if (isMoved(error) || (error instanceof ErreurApi && error.code === 'brouillon_garde')) return failed(error)
      setOutcome({ kind: 'not_adjusted', error })
    },
  })

  const invention = useRetryIdentity()
  const another = useMutation({
    mutationFn: ({ draftId, request }: { draftId: string; request: InventionRequest }) => inventRecipe(inventionBody(draftId, request)),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: (result, { request }) => onInvented?.(result.draft_id, remembered(request, result)),
    onError: (error) => {
      invention.failed(error)
      setOutcome({ kind: 'not_invented', error })
    },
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
    /** `parts` : les recettes du texte, telles que l'écran les montre à `version`. */
    split: (version: number, mode: SplitMode, parts: readonly DraftPart[]) => {
      if (start()) split.mutate({ version, mode, parts, key: nouvelleCle() })
    },
    keep: (version: number, force: boolean) => {
      if (start()) keep.mutate({ version, force, asNew: false, key: nouvelleCle() })
    },
    /** Une correction dont la recette a été supprimée entre-temps (`recipe_deleted`) : la garder comme une nouvelle recette. */
    keepAsNew: (version: number, force: boolean) => {
      if (start()) keep.mutate({ version, force, asNew: true, key: nouvelleCle() })
    },
    /** Rend faux quand une écriture est déjà en cours : la correction ne part pas. */
    edit: (version: number, next: DraftEdit) => {
      if (!start()) return false
      edit.mutate({ version, edit: next, key: nouvelleCle() })
      return true
    },
    adjust: (version: number, phrase: string) => {
      if (start()) adjust.mutate({ version, phrase, adjustmentId: adjustment.take({ version, phrase }) })
    },
    /** « Autre idée » : la même demande, sans les titres déjà proposés. */
    another: (request: InventionRequest) => {
      if (start()) another.mutate({ draftId: invention.take(request), request })
    },
    busy: answer.isPending || split.isPending || keep.isPending || edit.isPending || adjust.isPending || another.isPending,
    /** Une phrase ou une autre idée attend le modèle. */
    inventing: adjust.isPending || another.isPending,
    outcome,
    keptRecipe,
  }
}

const FIX_FAILURE_OF_CODE: Readonly<Record<string, FixFailure>> = {
  remarque_refusee: 'declined',
  brouillon_vide: 'empty',
  quota_cuisiner_epuise: 'quota_exhausted',
  limite_assistant: 'assistant_limited',
  assistant_indisponible: 'unavailable',
}

/** Pourquoi une phrase n'a pas corrigé une recette lue ou écrite ; une recette inventée a les siens (`inventionFailure`). */
export function fixFailure(error: Error): Said | string {
  const reason = error instanceof ErreurApi && error.code !== undefined ? FIX_FAILURE_OF_CODE[error.code] : undefined
  if (reason !== undefined) return fix.failure(reason)
  if (isUncertain(error)) return fix.failure('unavailable')
  return commonFailure(error)
}
