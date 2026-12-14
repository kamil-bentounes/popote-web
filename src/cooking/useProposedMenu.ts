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
  type MenuProposal,
  type ShownMenu,
  type UnderstoodFilters,
} from '../api/ressources/menu-proposal'
import { delaiDeReprise, reessaie } from '../api/reprises'
import type { ListeningTrouble } from './speechRecognition'
import type { Heard } from './useHoldToTalk'

/** Les 300 caractères d'une phrase que l'API lit. */
export const PHRASE_MAX = 300

/**
 * Ce qui a suivi le dernier appui ou la dernière phrase : le menu validé, la fin du classement (le menu affiché reste), un menu périmé
 * (un autre se demande), la dernière carte qui ne s'en va pas, ce que Popote a compris d'une phrase, une phrase qui ne dit aucun filtre,
 * trop d'aliments écartés, une phrase illisible ou Popote à sa limite du jour (le menu affiché reste), une écoute sans phrase, ou une
 * panne.
 */
export type ProposalOutcome =
  | { kind: 'confirmed' | 'no_more' | 'stale' | 'last_card' | 'not_understood' | 'too_many' | 'unreadable' | 'day_limit' | 'silence' }
  | { kind: 'understood'; filters: UnderstoodFilters }
  | { kind: 'unheard'; trouble: ListeningTrouble }
  | { kind: 'failed'; error: Error }

/** Ce qui part : le menu suivant, une recette à changer ou ses nouvelles parts, ou une phrase. */
type Asked =
  { kind: 'next' } | { kind: 'change'; card: string } | { kind: 'resize'; card: string; servings: number } | { kind: 'say'; phrase: string }

/** L'appui en cours d'envoi, ou la phrase en cours de lecture. */
export type PendingPress = { kind: 'another' | 'confirm' | 'say' } | { kind: 'change' | 'resize'; card: string }

/**
 * Le menu que Popote propose (§ 6.2) : le menu affiché, « Autre menu », « Changer », « − » et « + » (`resize`), « Ça me va », et ce
 * qu'on en dit (`say`, ou `heard` au micro). Un envoi à la fois, rien ne change à l'écran avant la réponse. Une phrase comprise remplace
 * le menu par le meilleur sous ses filtres, ou complète sous ces filtres les recettes déjà retenues ; ses filtres repartent ensuite avec
 * « Autre menu », « Changer » et les parts changées. « Ça me va » tire l'identifiant du geste à l'appui : ses reprises rejouent la
 * même validation. Validé, le menu ne change plus : `celebrated` relit la session et mène aux courses, ou à son plan si rien n'est à
 * acheter, à la place de la proposition (un retour arrière ne la redemanderait pas).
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
      case 'derniere_carte':
        return setOutcome({ kind: 'last_card' })
      case 'trop_de_filtres':
        return setOutcome({ kind: 'too_many' })
      case 'lecture_indisponible':
        return setOutcome({ kind: 'unreadable' })
      case 'limite_assistant':
        return setOutcome({ kind: 'day_limit' })
      default:
        setOutcome({ kind: 'failed', error })
    }
  }

  const completing = session.recipes.length > 0
  const demand = useMutation<MenuProposal, Error, { shown: ShownMenu; asked: Asked }>({
    scope: { id: `session-${session.id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: async ({ shown: { proposal, rank }, asked }) => {
      const { filters } = proposal
      if (asked.kind === 'next') return proposeMenu(session.id, nextDemand(completing, rank, filters))
      if (asked.kind === 'change') {
        return proposeMenu(session.id, { mode: 'change', menu_hash: proposal.menu_hash, card: asked.card, filters })
      }
      if (asked.kind === 'resize') {
        const { card, servings } = asked
        return proposeMenu(session.id, { mode: 'resize', menu_hash: proposal.menu_hash, card, servings, filters })
      }
      // Seul `propose` lit une phrase : ses filtres complètent ensuite les recettes retenues.
      const read = await proposeMenu(session.id, { mode: 'propose', phrase: asked.phrase, filters })
      if (read.understood === null || !completing) return read
      const completed = await proposeMenu(session.id, { mode: 'complete', filters: read.filters })
      return { ...completed, understood: read.understood }
    },
    onSuccess: (proposal, { shown: before, asked }) => {
      sending.current = false
      if (asked.kind === 'say') {
        if (proposal.understood === null) return setOutcome({ kind: 'not_understood' })
        setOutcome({ kind: 'understood', filters: proposal.understood })
      }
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

  const ask = (asked: Asked) => {
    const current = shown.data
    if (current !== undefined) send(() => demand.mutate({ shown: current, asked }))
  }

  const heard = (listened: Heard) => {
    if (listened.kind === 'said') return ask({ kind: 'say', phrase: listened.transcript.slice(0, PHRASE_MAX) })
    // Une écoute qui finit pendant un envoi ne cache pas sa réponse.
    if (sending.current) return
    setOutcome(listened.kind === 'silence' ? { kind: 'silence' } : { kind: 'unheard', trouble: listened.kind })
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
  if (demand.isPending) pending = pendingOf(demand.variables.asked)
  else if (confirmation.isPending) pending = { kind: 'confirm' }

  return {
    shown,
    outcome,
    pending,
    another: () => ask({ kind: 'next' }),
    change: (card: string) => ask({ kind: 'change', card }),
    resize: (card: string, servings: number) => ask({ kind: 'resize', card, servings }),
    say: (phrase: string) => ask({ kind: 'say', phrase }),
    heard,
    confirm: () => {
      const current = shown.data
      if (current !== undefined) send(() => confirmation.mutate({ menuHash: current.proposal.menu_hash, gesture: crypto.randomUUID() }))
    },
    celebrated,
  }
}

const pendingOf = (asked: Asked): PendingPress => {
  switch (asked.kind) {
    case 'next':
      return { kind: 'another' }
    case 'change':
    case 'resize':
      return { kind: asked.kind, card: asked.card }
    case 'say':
      return { kind: 'say' }
  }
}
