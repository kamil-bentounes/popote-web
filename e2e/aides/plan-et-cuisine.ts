import type { BrowserContext, Page } from '@playwright/test'
import { http, HttpResponse } from 'msw'
import type { components } from '../../src/api/schema.d.ts'
import { API, fresh, type household, LEA, problem, recipeId, SAM, whoSent } from './cuisiner.ts'

type Schemas = components['schemas']
type Crew = Schemas['Crew']
type CrewChange = Schemas['CrewChange']
type CookingPlan = Schemas['CookingPlan']
type PlanJob = Schemas['PlanJob']
type PlanTimeline = Schemas['PlanTimeline']
type Kitchen = Schemas['CookingKitchen']
type KitchenTimer = Schemas['KitchenTimer']
type CookingEnd = NonNullable<Kitchen['finished']>
type GestureSent = Schemas['StepGesture'] | Schemas['TimerGesture'] | Schemas['PauseGesture']

// Le plan et la cuisine de l'exemple du monde Cuisiner (spec § 20), pour Sam et Léa : des lasagnes et un curry. La fausse API tient les
// files des cuisiniers, les « Fait », les minuteurs et les présents ; chaque téléphone relit ce qu'un autre a changé.

type Household = ReturnType<typeof household>

interface Step {
  id: string
  text: string
  /** Le rang de sa recette dans `aides/cuisiner.ts`. */
  recipe: number
  minutes: number
  nature: 'hands' | 'watch' | 'alone'
  appliance: string | null
  temperature: number | null
  /** Les minutes du minuteur que son « Fait » démarre. */
  timer?: number
  /** Les étapes qu'elle attend : une fois elle-même donnée, leur « Fait » ne s'annule plus. */
  after?: string[]
}

const step = (id: string, text: string, recipe: number, minutes: number, overrides: Partial<Step> = {}): Step => ({
  id,
  text,
  recipe,
  minutes,
  nature: 'hands',
  appliance: null,
  temperature: null,
  ...overrides,
})

export const STEPS = {
  onions: step('s-oignons', 'Émince 3 oignons.', 2, 15),
  spices: step('s-epices', 'Fais revenir les oignons et les épices.', 2, 20, { appliance: 'plaques' }),
  simmer: step('s-mijoter', 'Ajoute les pois chiches et laisse mijoter.', 2, 25, { nature: 'watch', appliance: 'plaques', timer: 25 }),
  assemble: step('s-monter', 'Monte les lasagnes.', 1, 30),
  bake: step('s-enfourner', 'Enfourne les lasagnes.', 1, 5, { appliance: 'four', temperature: 180, timer: 35 }),
  baking: step('s-cuisson', 'Les lasagnes cuisent.', 1, 35, { nature: 'alone', appliance: 'four', temperature: 180 }),
  parmesan: step('s-parmesan', 'Râpe le parmesan.', 1, 5),
}

/** Le début de la cuisine : 11 h à Paris. */
const START = Date.parse('2026-11-14T10:00:00Z')

const CREW: Crew = {
  version: 3,
  source: 'last_session',
  cooks: [
    { person_id: SAM.id, name: null },
    { person_id: LEA.id, name: null },
  ],
  appliances: [
    { code: 'four', places: 2, available: true },
    { code: 'plaques', places: 4, available: true },
  ],
}

/** Où le plan pose chaque étape, selon le nombre de cuisiniers : son cuisinier (`null` : sans personne) et sa minute de départ. */
const PLACED: Record<number, [Step, number | null, number][]> = {
  1: [
    [STEPS.onions, 0, 0],
    [STEPS.spices, 0, 15],
    [STEPS.assemble, 0, 35],
    [STEPS.bake, 0, 65],
    [STEPS.baking, null, 70],
    [STEPS.simmer, 0, 70],
    [STEPS.parmesan, 0, 95],
  ],
  2: [
    [STEPS.onions, 0, 0],
    [STEPS.assemble, 1, 0],
    [STEPS.spices, 0, 15],
    [STEPS.bake, 1, 30],
    [STEPS.baking, null, 35],
    [STEPS.parmesan, 1, 35],
    [STEPS.simmer, 0, 35],
  ],
}
/** Les étapes l'une après l'autre : 2 h 15. */
const SEQUENTIAL_MIN = Object.values(STEPS).reduce((sum, each) => sum + each.minutes, 0)

function timelineOf({ cooks }: CrewChange): PlanTimeline {
  const steps = PLACED[cooks.length]!.map(([placed, cookRef, start]) => ({
    step_id: placed.id,
    appliance: placed.appliance,
    cook_ref: cookRef,
    duration_min: placed.minutes,
    label_code: null,
    nature: placed.nature,
    recipe_ids: [recipeId(placed.recipe)],
    start_min: start,
    temperature: placed.temperature,
    text: placed.text,
  }))
  const leave = Math.max(...steps.map(({ start_min, duration_min }) => start_min + duration_min))
  return {
    bottleneck: null,
    bounds: { gap: 0 },
    cooks: cooks.map((cook, ref) => ({ ref, person_id: 'person_id' in cook ? cook.person_id : null, name: null })),
    finish_at: new Date(START + (leave + 10) * 60_000).toISOString(),
    finish_min: leave + 10,
    leave_min: leave,
    phrases: [],
    sequential_min: SEQUENTIAL_MIN,
    steps,
  }
}

const changeOf = ({ cooks, appliances }: Crew): CrewChange => ({
  cooks: cooks.map((cook) => (cook.person_id === null ? { name: cook.name ?? '' } : { person_id: cook.person_id })),
  appliances: appliances.map(({ code, places, available }) => ({ code, places, available })),
})

/** La version d'un plan : l'empreinte de ses entrées, comme l'API ; les mêmes entrées donnent le même plan. */
const versionOf = (inputs: CrewChange) =>
  `plan-${[...JSON.stringify(inputs)].reduce((sum, character) => (sum * 31 + character.charCodeAt(0)) >>> 0, 7)}`

const STARTED: string[] = ['cooking', 'paused', 'to_store']

/**
 * Le plan de la session `id` : l'équipage posé remplace le précédent et avance sa version, demander le plan met un calcul en file (lu une
 * fois en cours, puis fini) sauf si le plan à jour répond déjà aux entrées ; « C'est parti ! » passe la session en cuisine, sauf quand
 * une autre du foyer y est déjà, en pause ou à ranger.
 */
export function plan(api: Household, id: string) {
  let posed: CrewChange | null = null
  let version = CREW.version
  let current: string | null = null
  const computed = new Map<string, CookingPlan>()
  const jobs = new Map<string, { reads: number; inputs: CrewChange }>()
  const inputs = () => posed ?? changeOf(CREW)
  const crewNow = (): Crew =>
    posed === null
      ? { ...CREW, version }
      : {
          version,
          source: 'session',
          cooks: posed.cooks.map((cook) =>
            'person_id' in cook ? { person_id: cook.person_id, name: null } : { person_id: null, name: cook.name },
          ),
          appliances: posed.appliances,
        }

  const handlers = [
    http.get(`${API}/cooking-sessions/${id}/crew`, () => fresh(crewNow())),
    http.put(`${API}/cooking-sessions/${id}/crew`, async ({ request }) => {
      if (request.headers.get('If-Match') !== `"v${version}"`) return problem(412, 'precondition_echouee')
      posed = (await request.json()) as CrewChange
      version += 1
      current = null
      return fresh(crewNow())
    }),
    http.post(`${API}/cooking-sessions/${id}/plans`, async ({ request }) => {
      const { job_id } = (await request.json()) as { job_id: string }
      if (current === versionOf(inputs())) return fresh({ plan_version: current })
      jobs.set(job_id, { reads: 0, inputs: inputs() })
      return fresh({ id: job_id, state: 'queued', plan_version: null, error_code: null, minutes_two: null } satisfies PlanJob, { status: 202 })
    }),
    http.get(`${API}/cooking-sessions/${id}/plan-jobs/:job`, ({ params }) => {
      const jobId = String(params.job)
      const job = jobs.get(jobId)
      if (job === undefined) return problem(404, 'travail_introuvable')
      job.reads += 1
      if (job.reads === 1) return fresh({ id: jobId, state: 'running', plan_version: null, error_code: null, minutes_two: null } satisfies PlanJob)
      const planVersion = versionOf(job.inputs)
      computed.set(planVersion, { version: planVersion, plan: timelineOf(job.inputs), no_plan_reason: null, exits: [] })
      current = planVersion
      return fresh({ id: jobId, state: 'done', plan_version: planVersion, error_code: null, minutes_two: null } satisfies PlanJob)
    }),
    http.get(`${API}/cooking-sessions/${id}/plans/current`, () => {
      const found = current === null ? undefined : computed.get(current)
      if (found === undefined) return problem(404, 'plan_introuvable')
      return fresh(found, { headers: { ETag: `"${found.version}"` } })
    }),
    http.post(`${API}/cooking-sessions/${id}/starts`, async ({ request }) => {
      const { plan_version } = (await request.json()) as { plan_version: string }
      const elsewhere = api.all().find((each) => each.id !== id && STARTED.includes(each.state))
      if (elsewhere !== undefined) return problem(409, 'autre_session_en_cuisine', { id: elsewhere.id })
      if (plan_version !== current) return problem(409, 'plan_perime')
      const started = api.change(id, { state: 'cooking' })
      return fresh({ id, started_at: new Date().toISOString(), state: 'cooking', version: started.version })
    }),
  ]

  return {
    handlers,
    /** Les versions des plans calculés, dans l'ordre de leur premier calcul. */
    versions: () => [...computed.keys()],
  }
}

export const COOK = { sam: '00000000-0000-4000-a000-000000000001', lea: '00000000-0000-4000-a000-000000000002' }
const PERSON_OF: Record<string, string> = { [COOK.sam]: SAM.id, [COOK.lea]: LEA.id }
const cookOf = (request: Request) => (whoSent(request).id === LEA.id ? COOK.lea : COOK.sam)

/** Un geste reçu : l'heure de l'appui que l'API en tire (le jeton de la lecture, plus le temps écoulé depuis), et celle de sa réception. */
export interface Received {
  kind: GestureSent['kind']
  target: string | null
  pressedAt: number
  receivedAt: number
}

/**
 * La cuisine de la session `id` : la file de chaque cuisinier, dans l'ordre que le plan lui donne. Sa carte est la première étape pas
 * faite ; les autres viennent d'avance. Un « Fait » d'une étape à minuteur le démarre ; « Annuler » remet l'étape ; une étape d'un autre
 * se prend tant qu'elle ne lui est pas donnée ; un cuisinier qui s'en va laisse ses étapes au premier qui reste, après les siennes.
 * « Annuler » est refusé dès qu'une étape qui attend la sienne est donnée ou faite ; « Passer » remet l'étape en fin de file ; « Pause »
 * met la session en pause ; `replan` donne de nouvelles files, comme un plan refait par l'API. Le jeton de synchro signe l'heure de la
 * lecture : un geste fait sans réseau dit l'heure de son appui. `now` est l'horloge de l'API : celle du navigateur, quand le scénario
 * fait passer le temps d'un coup. `guestNames` donne le prénom que l'API rend, à qui l'a ajouté, d'un cuisinier sans compte. La
 * dernière étape finie, sans minuteur qui tourne encore, finit la cuisine : la lecture porte le bilan (`finished`) et la session du
 * foyer `api`, si elle est donnée, passe à ranger.
 */
export function kitchen(
  id: string,
  start: Record<string, Step[]>,
  { now = Date.now, guestNames = {}, api }: { now?: () => number; guestNames?: Record<string, string>; api?: Household } = {},
) {
  const steps = new Map(Object.values(start).flatMap((queue) => queue.map((each) => [each.id, each])))
  const queues = new Map(Object.entries(start).map(([cook, queue]) => [cook, queue.map((each) => each.id)]))
  const present = new Set(queues.keys())
  const done = new Map<string, string>()
  let paused = false
  const timers = new Map<string, { timer: Omit<KitchenTimer, 'ends_at' | 'state'>; endsAt: number }>()
  const received: Received[] = []
  let version = 1
  const startedAt = now()
  let finished: CookingEnd | null = null

  const left = (cook: string) => queues.get(cook)!.filter((stepId) => !done.has(stepId))
  const currentOf = (cook: string) => left(cook)[0] ?? null
  const cardOf = (stepId: string) => {
    const { text, minutes, nature, appliance, temperature, recipe } = steps.get(stepId)!
    return {
      step_id: stepId,
      label_code: null,
      text,
      duration_min: minutes,
      nature,
      appliance,
      temperature,
      recipe_ids: [recipeId(recipe)],
      ingredients: [],
      passable: true,
    }
  }
  const minutesOf = (cook: string) => queues.get(cook)!.reduce((sum, stepId) => sum + steps.get(stepId)!.minutes, 0)
  const finishIfLast = (at: number) => {
    if (done.size < steps.size || timers.size > 0) return null
    const realMin = Math.round((at - startedAt) / 60_000)
    const plannedMin = Math.max(...[...queues.keys()].map(minutesOf))
    finished = { real_min: realMin, planned_min: plannedMin, delta_min: realMin - plannedMin, proposals: [] }
    api?.change(id, { state: 'to_store' })
    return finished
  }
  /** La règle de l'API, en petit : un « Fait » s'annule tant qu'aucune étape qui l'attend n'est finie ni donnée à un cuisinier. */
  const undoable = (stepId: string) => {
    const given = new Set([...done.keys(), ...[...present].map(currentOf)])
    return ![...steps.values()].some((each) => each.after?.includes(stepId) && given.has(each.id))
  }
  const screenOf = (me: string, at: number): Kitchen => {
    const [current = null, ...ahead] = left(me)
    const others = [...present].filter((cook) => cook !== me)
    return {
      session_state: finished !== null ? 'to_store' : paused || present.size === 0 ? 'paused' : 'cooking',
      my_cook_id: present.has(me) ? me : null,
      my_absent_cook_id: queues.has(me) && !present.has(me) ? me : null,
      hands_free: null,
      appliances_out: [],
      current: current === null ? null : { ...cardOf(current), given_at: new Date(START).toISOString() },
      waiting_for: [],
      ahead: ahead.map((stepId) => ({ ...cardOf(stepId), not_before: null, after_done_min: null })),
      progress: { done: done.size, total: steps.size },
      finish_at: new Date(START + Math.max(...[...present].map(minutesOf)) * 60_000).toISOString(),
      replanning: false,
      others: others.map((cook) => {
        const theirs = currentOf(cook)
        return {
          cook_id: cook,
          person_id: PERSON_OF[cook]!,
          display_name: guestNames[cook] ?? null,
          name: guestNames[cook] ?? null,
          current: theirs === null ? null : { step_id: theirs, label_code: null, text: steps.get(theirs)!.text },
        }
      }),
      others_todo: others.flatMap((cook) =>
        left(cook)
          .slice(1)
          .map((stepId) => ({ cook_id: cook, step_id: stepId, label_code: null, text: steps.get(stepId)!.text })),
      ),
      timers: [...timers.values()].map(({ timer, endsAt }) => ({
        ...timer,
        ends_at: new Date(endsAt).toISOString(),
        state: endsAt <= at ? 'ringing' : 'running',
      })),
      without_food_ids: [],
      finished,
      forced_finish: null,
      undoable_dones: [...done].filter(([stepId]) => undoable(stepId)).map(([, key]) => key),
      without_food_ids: [],
      server_now: new Date(at).toISOString(),
      sync_token: `jeton-${at}`,
    }
  }
  const changed = <T>(answer: T) => {
    version += 1
    return fresh(answer)
  }
  const pressedAt = ({ sync_token, elapsed_ms }: GestureSent, receivedAt: number) =>
    sync_token == null ? receivedAt : Number(sync_token.slice('jeton-'.length)) + (elapsed_ms ?? 0)

  const handlers = [
    http.get(`${API}/cooking-sessions/${id}/kitchen`, ({ request }) => {
      const etag = `"k${version}"`
      if (request.headers.get('If-None-Match') === etag) return new HttpResponse(null, { status: 304, headers: { ETag: etag } })
      // L'écran partagé lit la carte d'un autre cuisinier de sa cuisine (`cook_id`).
      const cook = new URL(request.url).searchParams.get('cook_id') ?? cookOf(request)
      return fresh(screenOf(cook, now()), { headers: { ETag: etag } })
    }),
    http.post(`${API}/cooking-sessions/${id}/gestures`, async ({ request }) => {
      const gesture = (await request.json()) as GestureSent
      const receivedAt = now()
      const at = pressedAt(gesture, receivedAt)
      received.push({ kind: gesture.kind, target: 'target_id' in gesture ? gesture.target_id : null, pressedAt: at, receivedAt })
      const doneAt = new Date(at).toISOString()
      switch (gesture.kind) {
        case 'done': {
          const cook = gesture.cook_id ?? cookOf(request)
          if (done.get(gesture.target_id) === gesture.key) return fresh({ step_id: gesture.target_id, done_at: doneAt })
          if (currentOf(cook) !== gesture.target_id) return problem(409, 'plan_perime')
          done.set(gesture.target_id, gesture.key)
          const step = steps.get(gesture.target_id)!
          if (step.timer !== undefined) {
            const timer = {
              id: `t-${step.id}`,
              step_id: step.id,
              label_code: null,
              appliance: step.appliance,
              recipe_ids: [recipeId(step.recipe)],
            }
            timers.set(timer.id, { timer, endsAt: at + step.timer * 60_000 })
          }
          return changed({ step_id: gesture.target_id, done_at: doneAt, finished: finishIfLast(at) })
        }
        case 'skip': {
          const cook = gesture.cook_id ?? cookOf(request)
          if (currentOf(cook) !== gesture.target_id) return problem(409, 'plan_perime')
          queues.set(cook, [...queues.get(cook)!.filter((stepId) => stepId !== gesture.target_id), gesture.target_id])
          return changed({ kind: 'skip', step_id: gesture.target_id })
        }
        case 'pause': {
          if (paused) return fresh({ kind: 'pause', outcome: 'already_done', paused_at: doneAt })
          paused = true
          return changed({ kind: 'pause', outcome: 'applied', paused_at: doneAt })
        }
        case 'out': {
          if (!timers.delete(gesture.target_id)) return problem(404, 'minuteur_introuvable')
          return changed({
            kind: 'out',
            timer_id: gesture.target_id,
            outcome: 'applied',
            step_id: null,
            done_at: doneAt,
            finished: finishIfLast(at),
          })
        }
        case 'plus5': {
          const running = timers.get(gesture.target_id)
          if (running === undefined) return problem(404, 'minuteur_introuvable')
          running.endsAt = Math.max(running.endsAt, at) + 5 * 60_000
          return changed({
            kind: 'plus5',
            timer_id: gesture.target_id,
            outcome: 'applied',
            ends_at: new Date(running.endsAt).toISOString(),
          })
        }
      }
    }),
    http.post(`${API}/cooking-sessions/${id}/gesture-cancellations`, async ({ request }) => {
      const { key } = (await request.json()) as Schemas['GestureCancellation']
      const stepId = [...done].find(([, doneKey]) => doneKey === key)?.[0]
      if (stepId === undefined) return problem(404, 'geste_introuvable')
      if (!undoable(stepId)) return problem(409, 'annulation_impossible')
      done.delete(stepId)
      timers.delete(`t-${stepId}`)
      return changed({ step_id: stepId, cancelled_at: new Date(now()).toISOString() })
    }),
    http.post(`${API}/cooking-sessions/${id}/steps/:stepId/claims`, async ({ request, params }) => {
      const stepId = String(params.stepId)
      const claim = (await request.json()) as Schemas['StepClaim']
      const holder = [...queues].find(([, queue]) => queue.includes(stepId))![0]
      if (done.has(stepId) || currentOf(holder) === stepId) return problem(409, 'etape_deja_prise')
      queues.set(
        holder,
        queues.get(holder)!.filter((each) => each !== stepId),
      )
      const helper = claim.cook_id ?? cookOf(request)
      queues.set(helper, [stepId, ...queues.get(helper)!])
      return changed({ step_id: stepId })
    }),
    http.post(`${API}/cooking-sessions/${id}/cooks/:cookId/departures`, ({ params }) => {
      const cook = String(params.cookId)
      if (!present.delete(cook))
        return fresh({ cook_id: cook, present: false, outcome: 'already_done', state: present.size === 0 ? 'paused' : 'cooking' })
      const [heir] = present
      if (heir !== undefined) {
        queues.set(heir, [...queues.get(heir)!, ...left(cook)])
        queues.set(
          cook,
          queues.get(cook)!.filter((stepId) => done.has(stepId)),
        )
      }
      return changed({ cook_id: cook, present: false, outcome: 'applied', state: heir === undefined ? 'paused' : 'cooking' })
    }),
  ]

  const replan = (next: Record<string, Step[]>) => {
    for (const [cook, queue] of Object.entries(next)) {
      queues.set(
        cook,
        queue.map((each) => each.id),
      )
    }
    version += 1
  }

  return { handlers, received, replan }
}

/**
 * Le réseau du téléphone, que le scénario coupe et rend. Coupé, le navigateur se sait sans réseau et un appel à l'API échoue comme sans
 * lui : la fausse API, branchée au même niveau (`target`) et avant, répondrait sinon comme si le réseau était là.
 */
export async function network(target: Page | BrowserContext) {
  const context = 'context' in target ? target.context() : target
  let cut = false
  await target.route('**/api/v1/**', (route) => (cut ? route.abort('internetdisconnected') : route.fallback()))
  return {
    cut: async () => {
      cut = true
      await context.setOffline(true)
    },
    restore: async () => {
      cut = false
      await context.setOffline(false)
    },
  }
}
