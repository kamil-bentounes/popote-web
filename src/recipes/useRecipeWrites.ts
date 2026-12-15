import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { openCorrection } from '../api/ressources/recipe-readings'
import {
  deleteRecipe,
  forgetSheet,
  placePreference,
  putPreference,
  rereadRecipes,
  rereadSheet,
  StalePreference,
  type Preference,
  type PreferenceKind,
} from '../api/ressources/recipes'

/** Ce que la fiche dit après un goût : celui qui est posé, celui qu'un autre a posé entre-temps, ou une panne. */
export type PreferenceOutcome = { kind: 'said'; preference: Preference } | { kind: 'stale' } | { kind: 'failed'; error: Error }

/**
 * « On aime », « Plus jamais » et les défaire. Rien ne change à l'écran avant la réponse de l'API ; un second appui pendant l'envoi
 * ne part pas. Une reprise après une réponse perdue garde la clé de l'appui ; une autre panne fait relire la fiche, qui montre ce
 * que l'API garde.
 */
export function usePreference(id: string) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<PreferenceOutcome | null>(null)
  // Posé au premier appui, avant tout rendu : un second appui aussitôt après ne part pas.
  const sending = useRef(false)

  const mutation = useMutation<Preference, Error, { kind: PreferenceKind; version: number; key: CleIdempotence }>({
    scope: { id: `recette-gout-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ kind, version, key }) => putPreference(id, kind, version, key),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: (preference) => {
      placePreference(queryClient, id, preference)
      // « Plus jamais » la retire de la liste, « On aime » la remonte : la liste se relira.
      void rereadRecipes(queryClient)
      setOutcome({ kind: 'said', preference })
    },
    onError: (error) => {
      if (error instanceof StalePreference) {
        placePreference(queryClient, id, error.current)
        return setOutcome({ kind: 'stale' })
      }
      setOutcome({ kind: 'failed', error })
      void rereadSheet(queryClient, id)
    },
  })

  return {
    say: (kind: PreferenceKind, version: number) => {
      if (sending.current) return
      sending.current = true
      setOutcome(null)
      mutation.mutate({ kind, version, key: nouvelleCle() })
    },
    reset: () => setOutcome(null),
    busy: mutation.isPending,
    outcome,
  }
}

/**
 * Pourquoi l'API n'a pas supprimé : déjà cuisinée (`409`) ou du catalogue (`403`), « Plus jamais » la retire de la liste ; au menu
 * d'une session pas encore cuisinée (`409 recette_au_menu`), elle se supprime une fois retirée du menu ; changée depuis sa lecture
 * (`412`), la fiche se relit ; une panne, on peut redemander.
 */
export type RemovalOutcome = { kind: 'cooked' | 'onMenu' | 'catalogue' | 'stale' } | { kind: 'failed'; error: Error }

/**
 * Supprimer une recette du foyer, à la version lue. Une fois faite, la liste est marquée à relire AVANT `onRemoved` (qui y revient) :
 * sa lecture encore fraîche montrerait la recette supprimée. Un `404` dit qu'elle n'existe plus : c'est le cas d'un premier envoi
 * dont la réponse s'est perdue, et la fiche n'a de toute façon plus rien à montrer.
 */
export function useRemoval(id: string, onRemoved: () => Promise<void>) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<RemovalOutcome | null>(null)
  const sending = useRef(false)

  const removed = async () => {
    void rereadRecipes(queryClient)
    await onRemoved()
    // Après le départ de la fiche : oubliée plus tôt, sa lecture encore à l'écran se referait et tomberait sur un `404`.
    forgetSheet(queryClient, id)
  }

  const mutation = useMutation<void, Error, number>({
    scope: { id: `recette-suppression-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: (version) => deleteRecipe(id, version),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: removed,
    onError: async (error) => {
      const status = error instanceof ErreurApi ? error.status : undefined
      const code = error instanceof ErreurApi ? error.code : undefined
      if (status === 404) return removed()
      if (status === 409) return setOutcome({ kind: code === 'recette_au_menu' ? 'onMenu' : 'cooked' })
      if (status === 403) return setOutcome({ kind: 'catalogue' })
      if (status === 412) {
        setOutcome({ kind: 'stale' })
        return rereadSheet(queryClient, id)
      }
      setOutcome({ kind: 'failed', error })
    },
  })

  return {
    remove: (version: number) => {
      if (sending.current) return
      sending.current = true
      setOutcome(null)
      mutation.mutate(version)
    },
    reset: () => setOutcome(null),
    busy: mutation.isPending,
    outcome,
  }
}

/**
 * Pourquoi « Corriger » n'a rien ouvert : la recette a changé depuis sa lecture (`412`, la fiche se relit) ; le foyer a déjà corrigé
 * cette recette du catalogue, et c'est sa copie qui se corrige (`409`) ; un brouillon ne la tient pas (`422`) ; une panne.
 */
export type CorrectionOutcome = { kind: 'stale' | 'too_large' } | { kind: 'replaced'; recipeId: string } | { kind: 'failed'; error: Error }

/**
 * « Corriger » (spec § 8.4) : ouvre un brouillon prérempli de la recette, à la version lue, puis y mène. Son identifiant est tiré à
 * l'appui : une reprise après une réponse perdue garde l'identifiant et la clé, et l'API ne l'ouvre qu'une fois. L'envoi reste en
 * cours jusqu'au brouillon : un second appui ne part pas.
 */
export function useCorrection(recipeId: string, onOpened: (draftId: string) => Promise<void>) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<CorrectionOutcome | null>(null)
  const sending = useRef(false)

  const mutation = useMutation<unknown, Error, { version: number; draftId: string; key: CleIdempotence }>({
    scope: { id: `recette-correction-${recipeId}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ version, draftId, key }) => openCorrection(recipeId, version, draftId, key),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: (_opened, { draftId }) => onOpened(draftId),
    onError: async (error) => {
      if (!(error instanceof ErreurApi)) return setOutcome({ kind: 'failed', error })
      if (error.status === 412) {
        setOutcome({ kind: 'stale' })
        return rereadSheet(queryClient, recipeId)
      }
      if (error.code === 'recette_deja_remplacee' && error.existingId !== undefined)
        return setOutcome({ kind: 'replaced', recipeId: error.existingId })
      if (error.code === 'recette_hors_bornes') return setOutcome({ kind: 'too_large' })
      setOutcome({ kind: 'failed', error })
    },
  })

  return {
    open: (version: number) => {
      if (sending.current) return
      sending.current = true
      setOutcome(null)
      mutation.mutate({ version, draftId: crypto.randomUUID(), key: nouvelleCle() })
    },
    reset: () => setOutcome(null),
    busy: mutation.isPending,
    outcome,
  }
}
