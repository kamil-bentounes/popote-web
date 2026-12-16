import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { MembreDuFoyer } from '../api/ressources/foyer'
import type { CookingPlan, Crew, CrewChange, PlanJob, PlanTimeline, TimelineStep } from '../api/ressources/plan'
import { API, problem, type Write } from './cooking'
import { foyerDe, LEA, SAM } from './foyer'

// Le plan d'une session simulé comme l'API le tient : l'équipage et sa version, les calculs relus jusqu'à leur fin, le plan des
// entrées posées. Le plan ne dépend que de ses entrées : les mêmes donnent la même version.

export const crew = (overrides: Partial<Crew> = {}): Crew => ({
  version: 3,
  source: 'last_session',
  cooks: [
    { person_id: SAM.id, name: null },
    { person_id: LEA.id, name: null },
  ],
  appliances: [
    { code: 'four', places: 2, available: true },
    { code: 'plaques', places: 4, available: true },
    { code: 'autocuiseur', places: 1, available: false },
  ],
  ...overrides,
})

// Le temps du plan selon le nombre de cuisiniers : 2 h 35 seul, 1 h 50 à deux.
const LEAVE_MIN: Record<number, number> = { 1: 155, 2: 110, 3: 95, 4: 90 }

/** Une frise sans étapes : ce qui se dit du plan. Fini à 12 h 20 à Paris. */
export const timeline = (cooks: number, overrides: Partial<PlanTimeline> = {}): PlanTimeline => ({
  bottleneck: null,
  bounds: { gap: 0 },
  cooks: Array.from({ length: cooks }, (_cook, ref) => ({ ref, person_id: null, name: `Cuisinier ${ref + 1}` })),
  finish_at: '2026-11-14T11:20:00Z',
  finish_min: (LEAVE_MIN[cooks] ?? 90) + 10,
  leave_min: LEAVE_MIN[cooks] ?? 90,
  phrases: [],
  sequential_min: 185,
  steps: [],
  ...overrides,
})

/** Une étape de la frise : par défaut, 10 minutes de gestes du premier cuisinier, au début. */
export const planStep = (step_id: string, overrides: Partial<TimelineStep> = {}): TimelineStep => ({
  step_id,
  appliance: null,
  cook_ref: 0,
  duration_min: 10,
  label_code: null,
  nature: 'hands',
  recipe_ids: [],
  start_min: 0,
  temperature: null,
  text: null,
  ...overrides,
})

interface PlanScript {
  crew?: Crew
  members?: MembreDuFoyer[]
  /** La frise des entrées posées ; `null` : aucun plan ne les tient. */
  timelineOf?: (posed: CrewChange) => PlanTimeline | null
  /** Sans plan, les issues que la session peut prendre. */
  exits?: CookingPlan['exits']
  /** Combien de lectures trouvent un calcul en cours avant sa fin. */
  runs?: number
  /** La session passe en cuisine (le premier « C'est parti ! » seulement). */
  onStart?: () => void
}

const changeOf = ({ cooks, appliances }: Crew): CrewChange => ({
  cooks: cooks.map((cook) => (cook.person_id === null ? { name: cook.name ?? '' } : { person_id: cook.person_id })),
  appliances: appliances.map(({ code, places, available }) => ({ code, places, available })),
})

const crewOf = (posed: CrewChange, version: number): Crew => ({
  version,
  source: 'session',
  cooks: posed.cooks.map((cook) => ('person_id' in cook ? { person_id: cook.person_id, name: null } : { person_id: null, name: cook.name })),
  appliances: posed.appliances,
})

/** La version d'un plan : l'empreinte de ses entrées. */
const versionOf = (inputs: CrewChange) => `plan-${[...JSON.stringify(inputs)].reduce((sum, character) => (sum * 31 + character.charCodeAt(0)) >>> 0, 7)}`

/**
 * L'équipage posé (`PUT …/crew`) remplace le précédent, avance la version et oublie le plan ; reposer le même ne change rien. Demander
 * le plan (`POST …/plans`) met un calcul en file, sauf si le plan à jour répond déjà aux entrées ; le calcul se lit en cours `runs`
 * fois, puis fini. « C'est parti ! » lance la session une fois, sur le plan à jour ; un second lancement rend la session lancée.
 * `refuse` fait refuser la prochaine écriture ; `end` finit autrement le prochain calcul.
 */
export function fakePlan(
  server: SetupServer,
  { crew: start = crew(), members = [SAM, LEA], timelineOf, exits = ['add_cook', 'gap_5'], runs = 1, onStart }: PlanScript = {},
) {
  let posed: CrewChange | null = start.source === 'session' ? changeOf(start) : null
  let version = start.version
  let current: string | null = null
  const computed = new Map<string, CookingPlan>()
  const jobs = new Map<string, { reads: number; inputs: CrewChange }>()
  const writes: Write[] = []
  const reads: string[] = []
  const next: { crew?: () => Response; plans?: () => Response; starts?: () => Response; end?: Partial<PlanJob> } = {}
  let launches = 0
  let household = members
  const inputs = () => posed ?? changeOf(start)
  const timelineFor = (posedInputs: CrewChange) => (timelineOf ? timelineOf(posedInputs) : timeline(posedInputs.cooks.length))

  server.use(
    http.get(`${API}/household`, () => HttpResponse.json(foyerDe(...household))),
    http.get(`${API}/cooking-sessions/:id/crew`, () => {
      reads.push('crew')
      return HttpResponse.json(posed === null ? { ...start, version } : crewOf(posed, version), { headers: { 'Cache-Control': 'no-store' } })
    }),
    http.put(`${API}/cooking-sessions/:id/crew`, async ({ request }) => {
      const body = (await request.json()) as CrewChange
      const ifMatch = request.headers.get('If-Match')
      writes.push({ method: 'PUT', path: 'crew', key: request.headers.get('Idempotency-Key'), ifMatch, body })
      const refusal = next.crew
      next.crew = undefined
      if (refusal !== undefined) return refusal()
      if (posed !== null && JSON.stringify(body) === JSON.stringify(posed)) return HttpResponse.json(crewOf(posed, version))
      if (ifMatch !== `"v${version}"`) return problem(412, 'precondition_echouee')
      posed = body
      version += 1
      current = null
      return HttpResponse.json(crewOf(posed, version))
    }),
    http.post(`${API}/cooking-sessions/:id/plans`, async ({ request }) => {
      const body = (await request.json()) as { job_id: string }
      writes.push({ method: 'POST', path: 'plans', key: request.headers.get('Idempotency-Key'), body })
      const refusal = next.plans
      next.plans = undefined
      if (refusal !== undefined) return refusal()
      if (current === versionOf(inputs())) return HttpResponse.json({ plan_version: current })
      jobs.set(body.job_id, { reads: 0, inputs: inputs() })
      return HttpResponse.json({ id: body.job_id, state: 'queued', plan_version: null, error_code: null, minutes_two: null } satisfies PlanJob, { status: 202 })
    }),
    http.get(`${API}/cooking-sessions/:id/plan-jobs/:job`, ({ params }) => {
      const job = jobs.get(String(params.job))
      if (job === undefined) return problem(404, 'travail_introuvable')
      job.reads += 1
      const id = String(params.job)
      if (job.reads <= runs) return HttpResponse.json({ id, state: 'running', plan_version: null, error_code: null, minutes_two: null } satisfies PlanJob)
      const end = next.end
      next.end = undefined
      if (end !== undefined) return HttpResponse.json({ id, state: 'failed', plan_version: null, error_code: null, minutes_two: null, ...end } satisfies PlanJob)
      const planVersion = versionOf(job.inputs)
      const plan = timelineFor(job.inputs)
      computed.set(
        planVersion,
        plan === null
          ? { version: planVersion, plan, no_plan_reason: 'proved_impossible', exits }
          : { version: planVersion, plan, no_plan_reason: null, exits: [] },
      )
      current = planVersion
      return HttpResponse.json({ id, state: 'done', plan_version: planVersion, error_code: null, minutes_two: null } satisfies PlanJob)
    }),
    http.get(`${API}/cooking-sessions/:id/plans/current`, () => {
      reads.push('plan')
      const plan = current === null ? undefined : computed.get(current)
      if (plan === undefined) return problem(404, 'plan_introuvable')
      return HttpResponse.json(plan, { headers: { ETag: `"${plan.version}"`, 'Cache-Control': 'no-store' } })
    }),
    http.post(`${API}/cooking-sessions/:id/starts`, async ({ request, params }) => {
      const body = (await request.json()) as { plan_version: string }
      writes.push({ method: 'POST', path: 'starts', key: request.headers.get('Idempotency-Key'), body })
      const refusal = next.starts
      next.starts = undefined
      if (refusal !== undefined) return refusal()
      if (launches === 0) {
        if (body.plan_version !== current) return problem(409, 'plan_perime')
        launches += 1
        onStart?.()
      }
      return HttpResponse.json({ id: String(params.id), started_at: '2026-11-14T09:40:00Z', state: 'cooking', version: version + 1 })
    }),
  )

  return {
    writes,
    reads,
    /** La prochaine demande de plan (`plans`), le prochain équipage posé (`crew`) ou le prochain lancement (`starts`) est refusé ainsi. */
    refuse: (refusal: () => Response, at: 'crew' | 'plans' | 'starts' = 'plans') => {
      next[at] = refusal
    },
    /** Une personne quitte le foyer. */
    leave: (personId: string) => {
      household = household.filter((member) => member.id !== personId)
    },
    /** Le prochain calcul finit ainsi. */
    end: (job: Partial<PlanJob>) => {
      next.end = job
    },
    /** Ce que l'autre téléphone a posé entre-temps. */
    pose: (change: CrewChange) => {
      posed = change
      version += 1
      current = null
    },
    /** Les versions des plans calculés, dans l'ordre de leur premier calcul. */
    versions: () => [...computed.keys()],
    /** Combien de fois la session est passée en cuisine. */
    launches: () => launches,
  }
}
