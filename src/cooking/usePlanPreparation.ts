import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { rereadCooking } from '../api/ressources/cooking'
import { foyerOptions } from '../api/ressources/foyer'
import {
  crewOptions,
  putCrew,
  readPlanJob,
  requestPlan,
  rereadPlan,
  type CrewChange,
  type PlanJob,
  type PlanRefusal,
} from '../api/ressources/plan'
import { delaiDeReprise, reessaie } from '../api/reprises'

/** Le calcul se relit toutes les 1 à 2 secondes (contrat de `GET …/plan-jobs/{job_id}`). */
export const POLL_MS = 1500

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const isRunning = (job: PlanJob) => job.state === 'queued' || job.state === 'running'

/**
 * Pourquoi le plan n'est pas là : un refus d'avant le calcul, un calcul qui n'a pas abouti, l'équipage ou le menu changés entre-temps
 * (`412`, `entrees_perimees`, un calcul remplacé par celui de l'autre téléphone), une personne cochée partie du foyer, un équipage
 * refusé, ou une panne (on peut redemander).
 */
export type PreparationOutcome =
  | { kind: 'refused'; refusal: PlanRefusal }
  | { kind: 'not_computed' | 'stale' | 'cook_left' | 'invalid' }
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

function outcomeOf(prepared: Prepared): PreparationOutcome | null {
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

/**
 * « Préparer le plan » (§ 10.1) : poser l'équipage s'il a changé, demander le plan, relire son calcul jusqu'à la fin, puis lire le
 * plan. Un envoi à la fois, rien à l'écran avant la réponse. Les clés et l'identifiant du calcul sont tirés à l'appui et gardent leur
 * valeur aux reprises : une reprise repose le même équipage et retrouve le même calcul. `onPosed` dit que l'équipage de l'API fait
 * foi : posé, refusé pour une raison qui ne tient pas à lui, ou changé ailleurs.
 */
export function usePlanPreparation(id: string, onPosed: () => void) {
  const queryClient = useQueryClient()
  const [outcome, setOutcome] = useState<PreparationOutcome | null>(null)
  const sending = useRef(false)

  const mutation = useMutation<Prepared, Error, Preparation>({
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
    onError: async (error) => {
      sending.current = false
      if (!(error instanceof ErreurApi)) return setOutcome({ kind: 'failed', error })
      if (error.status === 412 || error.code === 'entrees_perimees') return reread({ kind: 'stale' })
      if (error.code === 'session_etat_incompatible') return reread(null)
      if (error.code === 'cuisinier_hors_du_foyer') {
        await queryClient.invalidateQueries({ queryKey: foyerOptions.queryKey })
        return reread({ kind: 'cook_left' })
      }
      setOutcome(error.code === 'equipage_invalide' ? { kind: 'invalid' } : { kind: 'failed', error })
    },
  })

  // L'équipage, le menu ou la session ont changé ailleurs : l'écran montre ce que l'API garde, une fois relu.
  async function reread(next: PreparationOutcome | null) {
    setOutcome(next)
    await rereadCooking(queryClient, id)
    onPosed()
  }

  return {
    prepare: (change: CrewChange | null, version: number) => {
      if (sending.current) return
      sending.current = true
      setOutcome(null)
      mutation.mutate({ change, version, crewKey: nouvelleCle(), planKey: nouvelleCle(), jobId: crypto.randomUUID() })
    },
    busy: mutation.isPending,
    outcome,
  }
}
