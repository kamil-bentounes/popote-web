import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { removeWaitingRecipes, rereadCooking } from '../api/ressources/cooking'
import { foyerOptions } from '../api/ressources/foyer'
import {
  crewOptions,
  putCrew,
  readPlanJob,
  requestPlan,
  rereadPlan,
  startCooking,
  type CrewChange,
  type PlanJob,
  type PlanRefusal,
  type StartAnswer,
} from '../api/ressources/plan'
import { delaiDeReprise, reessaie } from '../api/reprises'

/** Le calcul se relit toutes les 1 à 2 secondes (contrat de `GET …/plan-jobs/{job_id}`). */
export const POLL_MS = 1500

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const isRunning = (job: PlanJob) => job.state === 'queued' || job.state === 'running'

/**
 * Pourquoi le plan n'est pas là ou ne part pas : un refus (d'avant le calcul, ou une recette disparue au lancement), un calcul qui n'a
 * pas abouti, l'équipage ou le menu changés entre-temps (`412`, `entrees_perimees`, un calcul remplacé par celui de l'autre téléphone,
 * un plan périmé au lancement), une personne cochée partie du foyer, un équipage refusé, une autre session déjà en cuisine, ou une
 * panne (on peut redemander). Ou les recettes qu'un refus a fait retirer du menu, nommées : le plan se redemande sans elles.
 */
export type PlanOutcome =
  | { kind: 'refused'; refusal: PlanRefusal }
  | { kind: 'removed'; titles: readonly string[] }
  | { kind: 'not_computed' | 'stale' | 'cook_left' | 'invalid' }
  | { kind: 'elsewhere'; sessionId: string }
  | { kind: 'failed'; error: Error }

type Prepared = { kind: 'ready' } | { kind: 'refused'; refusal: PlanRefusal } | { kind: 'ended'; job: PlanJob }

interface Preparation {
  /** L'équipage à poser d'abord ; `null` : celui de la session est le bon. */
  change: CrewChange | null
  version: number
  crewKey: CleIdempotence
  planKey: CleIdempotence
  jobId: string
}

function outcomeOf(prepared: Prepared): PlanOutcome | null {
  switch (prepared.kind) {
    case 'ready':
      return null
    case 'refused':
      return prepared
    case 'ended':
      if (prepared.job.state === 'superseded') return { kind: 'stale' }
      return prepared.job.error_code === 'trop_gros' ? { kind: 'refused', refusal: { code: 'plan_trop_gros' } } : { kind: 'not_computed' }
  }
}

interface Start {
  planVersion: string
  key: CleIdempotence
}

interface Removal {
  recipeIds: readonly string[]
  /** Lus avant l'envoi : retirées, les recettes ne sont plus dans la session relue. */
  titles: readonly string[]
}

/**
 * « Préparer le plan » (§ 10.1) : poser l'équipage s'il a changé, demander le plan, relire son calcul jusqu'à la fin, puis lire le
 * plan. « Je l'enlève » (§ 10.1) : retirer du menu les recettes d'un appareil manquant, puis relire la session sans elles. « C'est
 * parti ! » (§ 10.4) : lancer la session sur le plan lu, puis la relire, lancée. Un envoi à la fois, rien à l'écran
 * avant la réponse. Les clés et l'identifiant du calcul sont tirés à l'appui et gardent leur valeur aux reprises : une reprise repose
 * le même équipage, retrouve le même calcul, rejoue le même lancement. `onPosed` dit que l'équipage de l'API fait foi : posé, refusé
 * pour une raison qui ne tient pas à lui, ou changé ailleurs.
 */
export function usePlanRequests(id: string, onPosed: () => void) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<PlanOutcome | null>(null)
  const sending = useRef(false)

  const onError = async (error: Error) => {
    sending.current = false
    if (!(error instanceof ErreurApi)) return setOutcome({ kind: 'failed', error })
    // Au lancement, `plan_perime` et `aucun_plan` : le plan lu n'est plus celui des entrées ; il se redemande.
    if (error.status === 412 || ['entrees_perimees', 'plan_perime', 'aucun_plan'].includes(error.code ?? '')) return reread({ kind: 'stale' })
    if (error.code === 'session_etat_incompatible') return reread(null)
    if (error.code === 'cuisinier_hors_du_foyer') {
      await queryClient.invalidateQueries({ queryKey: foyerOptions.queryKey })
      return reread({ kind: 'cook_left' })
    }
    // `prenom_deja_la` : un invité au prénom d'un cuisinier que l'écran ne savait pas là (un prénom changé ailleurs entre-temps).
    setOutcome(['equipage_invalide', 'prenom_deja_la'].includes(error.code ?? '') ? { kind: 'invalid' } : { kind: 'failed', error })
  }

  const preparation = useMutation<Prepared, Error, Preparation>({
    scope: { id: `session-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: async ({ change, version, crewKey, planKey, jobId }) => {
      if (change !== null) queryClient.setQueryData(crewOptions(id).queryKey, await putCrew(id, change, version, crewKey))
      const answer = await requestPlan(id, jobId, planKey)
      if (answer.kind === 'current') return { kind: 'ready' }
      if (answer.kind === 'refused') return answer
      let job = answer.job
      while (isRunning(job)) {
        await wait(POLL_MS)
        job = await readPlanJob(id, job.id)
      }
      return job.state === 'done' ? { kind: 'ready' } : { kind: 'ended', job }
    },
    onSuccess: async (prepared) => {
      sending.current = false
      setOutcome(outcomeOf(prepared))
      await rereadPlan(queryClient, id)
      onPosed()
    },
    onError,
  })

  const launch = useMutation<StartAnswer, Error, Start>({
    scope: { id: `session-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ planVersion, key }) => startCooking(id, planVersion, key),
    onSuccess: async (answer) => {
      // Lancée, la session relue mène à la cuisine : l'envoi dure jusque-là.
      if (answer.kind === 'started') await rereadCooking(queryClient, id)
      else setOutcome(answer.kind === 'elsewhere' ? answer : { kind: 'refused', refusal: answer.refusal })
      sending.current = false
    },
    onError,
  })

  const removal = useMutation<'removed' | 'started', Error, Removal>({
    scope: { id: `session-${id}` },
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ recipeIds }) => removeWaitingRecipes(queryClient, id, recipeIds),
    onSuccess: (answer, { titles }) => {
      sending.current = false
      // Une recette commencée entre-temps : la session est en cuisine, sa relecture y mène.
      return reread(answer === 'removed' ? { kind: 'removed', titles } : null)
    },
    onError,
  })

  // L'équipage, le menu ou la session ont changé ailleurs : l'écran montre ce que l'API garde, une fois relu.
  async function reread(next: PlanOutcome | null) {
    setOutcome(next)
    await rereadCooking(queryClient, id)
    onPosed()
  }

  const send = (request: () => void) => {
    if (sending.current) return
    sending.current = true
    setOutcome(null)
    request()
  }

  return {
    prepare: (change: CrewChange | null, version: number) =>
      send(() => preparation.mutate({ change, version, crewKey: nouvelleCle(), planKey: nouvelleCle(), jobId: crypto.randomUUID() })),
    start: (planVersion: string) => send(() => launch.mutate({ planVersion, key: nouvelleCle() })),
    remove: (recipeIds: readonly string[], titles: readonly string[]) => send(() => removal.mutate({ recipeIds, titles })),
    preparing: preparation.isPending,
    busy: preparation.isPending || launch.isPending || removal.isPending,
    outcome,
  }
}
