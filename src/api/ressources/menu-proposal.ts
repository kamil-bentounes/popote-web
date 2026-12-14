import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import { nouvelleCle } from '../idempotence'
import type { components } from '../schema'
import type { CookingSession } from './cooking'

/*
 * Le menu que Popote propose (spec du monde Cuisiner, § 6.2) : le meilleur du classement, le suivant, une carte changée, ou les recettes
 * retenues complétées, sous les filtres qu'une phrase a dits ; « Ça me va » le valide.
 */
type Schemas = components['schemas']
export type MenuDemand = Schemas['MenuDemand']
export type MenuProposal = Schemas['MenuProposal']
export type MenuItem = Schemas['MenuItem']
export type MenuReason = MenuItem['reason']
/** Les filtres en vigueur d'un menu, à renvoyer tels quels avec les demandes suivantes. */
export type MenuFilters = MenuProposal['filters']
/** Ce que Popote a compris d'une phrase, pour le récapitulatif. */
export type UnderstoodFilters = Schemas['UnderstoodFilters']
export type DishType = Schemas['DishType']
export type MenuJob = Schemas['PlanJob']
export type ConfirmedMenu = Schemas['ConfirmedMenu']

/** Le temps d'un menu se relit toutes les 1 à 2 secondes (contrat de `GET …/plan-jobs/{job_id}`), comme le calcul d'un plan. */
export const MINUTES_POLL_MS = 1500

/** Un menu de l'API : les mêmes entrées redonnent le même menu, sans clé d'idempotence (rien n'est retenu). */
export const proposeMenu = (id: string, demand: MenuDemand) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/menu-proposals', {
      params: { path: { id } },
      body: demand,
    }),
  )

/** Le menu affiché, et le rang du classement d'où il vient : un menu changé d'une carte n'en a plus, « Autre menu » part du sien. */
export interface ShownMenu {
  proposal: MenuProposal
  rank: number
}

/** Le menu suivant du classement, sous les mêmes filtres : celui d'après, ou la complétion d'après quand des recettes étaient retenues. */
export const nextDemand = (completing: boolean, rank: number, filters: MenuFilters): MenuDemand => ({
  mode: completing ? 'complete' : 'another',
  rank,
  filters,
})

/**
 * Le menu affiché pour cette version de la session : le meilleur, ou ses recettes retenues complétées jusqu'à la cible. « Autre menu »
 * et « Changer » le remplacent. Il vaut une heure côté API, pour cette version : un changement de la session en demande un autre.
 */
export const menuProposalOptions = (session: Pick<CookingSession, 'id' | 'version' | 'recipes'>) =>
  queryOptions({
    queryKey: ['cuisiner', 'proposition', session.id, session.version],
    queryFn: async (): Promise<ShownMenu> => {
      const proposal = await proposeMenu(session.id, { mode: session.recipes.length > 0 ? 'complete' : 'propose' })
      return { proposal, rank: proposal.rank ?? 0 }
    },
    staleTime: Infinity,
  })

/** Le calcul n'est pas fini : il n'a pas encore été lu, ou il est en file ou en cours. */
export const isComputing = (job: MenuJob | undefined) => job === undefined || job.state === 'queued' || job.state === 'running'

/** Le calcul du temps d'un menu, relu jusqu'à sa fin. */
export const menuMinutesOptions = (id: string, jobId: string) =>
  queryOptions({
    queryKey: ['cuisiner', 'proposition', id, 'temps', jobId],
    queryFn: ({ signal }) =>
      lit(client.GET('/api/v1/cooking-sessions/{id}/plan-jobs/{job_id}', { params: { path: { id, job_id: jobId } }, signal })),
    staleTime: Infinity,
    refetchInterval: (query) => (isComputing(query.state.data) ? MINUTES_POLL_MS : false),
  })

/** « Ça me va » : `gesture`, tiré pour le menu affiché, rejoue la même validation. */
export const confirmMenu = (id: string, menuHash: string, gesture: string) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/menu-confirmations', {
      params: { path: { id }, header: { 'Idempotency-Key': nouvelleCle(() => gesture) } },
      body: { key: gesture, menu_hash: menuHash },
    }),
  )
