import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useCallback, useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { rereadCooking, type CookingSession } from '../api/ressources/cooking'
import {
  confirmMenu,
  menuProposalOptions,
  nextDemand,
  proposeMenu,
  type ConfirmedMenu,
  type MenuDemand,
  type MenuProposal,
  type ShownMenu,
} from '../api/ressources/menu-proposal'
import { delaiDeReprise, reessaie } from '../api/reprises'

/**
 * Ce qui a suivi le dernier appui : le menu validé, la fin du classement (le menu affiché reste), un menu périmé (un autre se
 * demande), ou une panne.
 */
export type ProposalOutcome = { kind: 'confirmed' | 'no_more' | 'stale' } | { kind: 'failed'; error: Error }

/** Ce qui part : la recette à changer, ou rien pour « Autre menu ». */
type Asked = { card: string | null }

/** L'appui en cours d'envoi. */
export type PendingPress = { kind: 'another' | 'confirm' } | { kind: 'change'; card: string }

/**
 * Le menu que Popote propose (§ 6.2) : le menu affiché, « Autre menu », « Changer » et « Ça me va ». Un envoi à la fois, rien ne
 * change à l'écran avant la réponse. « Ça me va » tire l'identifiant du geste à l'appui : ses reprises rejouent la même validation.
 * Validé, le menu ne change plus : `celebrated` relit la session et mène aux courses, ou à son plan si rien n'est à acheter, à la
 * place de la proposition (un retour arrière ne la redemanderait pas).
 */
export function useProposedMenu(session: CookingSession) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const options = menuProposalOptions(session)
  const shown = useQuery(options)
  const [outcome, setOutcome] = useState<ProposalOutcome | null>(null)
  // Posé à l'appui, avant tout rendu : un second appui aussitôt après ne part pas. Validé, le menu le garde.
  const sending = useRef(false)

  const onError = async (error: Error) => {
    sending.current = false
    if (!(error instanceof ErreurApi)) return setOutcome({ kind: 'failed', error })
    switch (error.code) {
      case 'plus_de_menu':
        return setOutcome({ kind: 'no_more' })
      case 'menu_perime':
      case 'carte_hors_du_menu':
        setOutcome({ kind: 'stale' })
        // La session a pu changer ailleurs (un autre menu suit sa version), ou le menu affiché a expiré (il se redemande).
        await rereadCooking(queryClient, session.id)
        return queryClient.invalidateQueries({ queryKey: options.queryKey })
      case 'session_etat_incompatible':
        return rereadCooking(queryClient, session.id)
      default:
        setOutcome({ kind: 'failed', error })
    }
  }

  const demand = useMutation<MenuProposal, Error, { shown: ShownMenu } & Asked>({
    scope: { id: `session-${session.id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ shown: { proposal, rank }, card }) => {
      const asked: MenuDemand =
        card === null ? nextDemand(session.recipes.length > 0, rank) : { mode: 'change', menu_hash: proposal.menu_hash, card }
      return proposeMenu(session.id, asked)
    },
    onSuccess: (proposal, { shown: before }) => {
      sending.current = false
      queryClient.setQueryData(options.queryKey, { proposal, rank: proposal.rank ?? before.rank })
    },
    onError,
  })

  const confirmation = useMutation<ConfirmedMenu, Error, { menuHash: string; gesture: string }>({
    scope: { id: `session-${session.id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ menuHash, gesture }) => confirmMenu(session.id, menuHash, gesture),
    onSuccess: () => setOutcome({ kind: 'confirmed' }),
    onError,
  })

  const send = (request: () => void) => {
    if (sending.current) return
    sending.current = true
    setOutcome(null)
    request()
  }

  const ask = (card: string | null) => {
    const current = shown.data
    if (current !== undefined) send(() => demand.mutate({ shown: current, card }))
  }

  const confirmedState = confirmation.data?.state
  const celebrated = useCallback(() => {
    const reread = rereadCooking(queryClient, session.id)
    if (confirmedState === 'shopping') return void navigate({ to: '/courses', replace: true })
    // Rien à acheter : la session est déjà prête (§ 4.2) ; rejouée, la validation rend l'état du moment, et l'écran du plan mène à
    // l'étape de la session. Il attend la session relue, sinon il la croirait encore au menu.
    void reread.then(() => navigate({ to: '/cuisiner/session/$id/plan', params: { id: session.id }, replace: true }))
  }, [queryClient, navigate, session.id, confirmedState])

  let pending: PendingPress | null = null
  if (demand.isPending) pending = demand.variables.card === null ? { kind: 'another' } : { kind: 'change', card: demand.variables.card }
  else if (confirmation.isPending) pending = { kind: 'confirm' }

  return {
    shown,
    outcome,
    pending,
    another: () => ask(null),
    change: (card: string) => ask(card),
    confirm: () => {
      const current = shown.data
      if (current !== undefined) send(() => confirmation.mutate({ menuHash: current.proposal.menu_hash, gesture: crypto.randomUUID() }))
    },
    celebrated,
  }
}
