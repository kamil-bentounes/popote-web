import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { cookingStateOptions, rereadCooking, retainRecipe, sessionOptions, type CookingSession, type OpenSession } from '../api/ressources/cooking'
import { menuRefusal, type MenuOutcome } from '../cooking/useMenuWrites'

/** Ce que la fiche dit après « Ajouter » : la recette est au menu de `session`, elle y était déjà, aucun menu n'est ouvert, ou un refus. */
export type MenuAdditionOutcome = { kind: 'added' | 'already'; session: OpenSession } | { kind: 'no_menu' } | MenuOutcome

interface Retain {
  session: OpenSession
  servings: number
  key: CleIdempotence
}

/**
 * « Ajouter : N parts » (spec § 7.2) : retenir la recette, aux parts choisies, dans la session au menu. Les sessions se relisent à
 * l'appui : sans menu ouvert, Popote propose d'en ouvrir un ; à plusieurs, la personne choisit le sien (`choice`), dans l'ordre de
 * l'API. Un second appui pendant la lecture ou l'envoi ne part pas ; une reprise après une réponse perdue garde la clé de l'appui.
 */
export function useMenuAddition(recipeId: string) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<MenuAdditionOutcome | null>(null)
  const [choice, setChoice] = useState<{ menus: readonly OpenSession[]; servings: number } | null>(null)
  const [reading, setReading] = useState(false)
  // Posé au premier appui, avant tout rendu : un second appui aussitôt après ne part pas.
  const sending = useRef(false)

  const mutation = useMutation<CookingSession, Error, Retain>({
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ session, servings, key }) => retainRecipe(session.id, recipeId, servings, key),
    onSettled: () => {
      sending.current = false
    },
    onSuccess: (written, { session }) => {
      queryClient.setQueryData(sessionOptions(session.id).queryKey, written)
      void rereadCooking(queryClient, session.id)
      setOutcome({ kind: 'added', session })
    },
    onError: (error, { session }) => {
      const refusal = menuRefusal(queryClient, session.id, error)
      setOutcome(refusal.kind === 'already' ? { kind: 'already', session } : refusal)
    },
  })

  const retain = (session: OpenSession, servings: number) => mutation.mutate({ session, servings, key: nouvelleCle() })

  const add = async (servings: number) => {
    if (sending.current) return
    sending.current = true
    setOutcome(null)
    setReading(true)
    try {
      const { sessions } = await queryClient.fetchQuery(cookingStateOptions)
      const menus = sessions.filter((session) => session.state === 'menu')
      const [only] = menus
      if (menus.length === 1 && only !== undefined) return retain(only, servings)
      sending.current = false
      if (menus.length === 0) setOutcome({ kind: 'no_menu' })
      else setChoice({ menus, servings })
    } catch (error) {
      sending.current = false
      setOutcome({ kind: 'failed', error: error instanceof Error ? error : new Error(String(error)) })
    } finally {
      setReading(false)
    }
  }

  return {
    add: (servings: number) => void add(servings),
    choice,
    choose: (session: OpenSession) => {
      if (choice === null || sending.current) return
      sending.current = true
      setChoice(null)
      retain(session, choice.servings)
    },
    dismiss: () => setChoice(null),
    busy: reading || mutation.isPending,
    outcome,
  }
}
