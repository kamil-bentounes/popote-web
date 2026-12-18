import { http, HttpResponse } from 'msw'
import type { SetupServer } from 'msw/node'
import type { CurrentCard, Kitchen, KitchenTimer } from '../api/ressources/cooking-kitchen'
import type { Crew } from '../api/ressources/plan'
import type { RecipeSheet } from '../api/ressources/recipes'
import type { components } from '../api/schema'
import type { KeptKitchen, Owner } from '../cooking/kitchen-store'
import { API, problem } from './cooking'
import { foyerDe, LEA, SAM } from './foyer'

// L'écran de cuisine simulé comme l'API le rend : un écran par cuisinier, son `ETag` (qui ne dépend pas de l'heure du serveur), une
// `304` quand rien n'a changé, et l'heure du serveur, que `clockAheadMs` met en avance sur celle de l'appareil.

export const CURRY = '00000000-0000-4000-8000-0000000c0001'
export const LASAGNES = '00000000-0000-4000-8000-0000000c0002'
export const TOM = '00000000-0000-4000-8000-0000000d0003'
export const LEA_COOK = '00000000-0000-4000-8000-0000000d0002'
/** Le cuisinier de qui tient le téléphone (`my_cook_id`). */
export const MY_COOK = '00000000-0000-4000-8000-0000000d0001'
/** Le jeton de synchro que rend la fausse API ; un geste fait sans réseau le renvoie. */
export const SYNC_TOKEN = 'jeton-de-synchro'

/**
 * Un écran sans l'heure du serveur, que la fausse API pose à chaque lecture, ni l'échéance de ses minuteurs : `timersIn` la dit en durée.
 * Sans `undoable_dones`, tout « Fait » envoyé et pas annulé s'annule encore.
 */
type KitchenShown = Omit<Kitchen, 'server_now' | 'undoable_dones'> & { timersIn?: TimerShown[]; undoable_dones?: string[] }

export const kitchen = (overrides: Partial<KitchenShown> = {}): KitchenShown => ({
  session_state: 'cooking',
  my_cook_id: MY_COOK,
  my_absent_cook_id: null,
  hands_free: null,
  appliances_out: [],
  current: null,
  waiting_for: [],
  ahead: [],
  progress: { done: 7, total: 31 },
  finish_at: '2026-11-14T11:20:00Z',
  replanning: false,
  others: [],
  others_todo: [],
  timers: [],
  without_food_ids: [],
  finished: null,
  forced_finish: null,
  without_food_ids: [],
  sync_token: SYNC_TOKEN,
  ...overrides,
})

/** Une cuisine gardée sur l'appareil, sans geste en attente ; Sam la garde, sauf autre `owner`. */
export const keptKitchen = (session: string, owner: Owner = { household: 'f1', person: 'p1' }, savedOn = Date.now()): KeptKitchen => ({
  ...owner,
  session,
  kitchen: { ...kitchen({ current: card('c1') }), undoable_dones: [], server_now: '2026-11-14T10:00:00Z' },
  readOn: savedOn,
  pending: [],
  savedOn,
})

export const card = (step_id: string, overrides: Partial<CurrentCard> = {}): CurrentCard => ({
  step_id,
  nature: 'hands',
  label_code: null,
  text: 'Émince 3 oignons.',
  duration_min: 4,
  appliance: null,
  temperature: null,
  recipe_ids: [CURRY],
  ingredients: [],
  passable: true,
  given_at: '2026-11-14T10:00:00Z',
  ...overrides,
})

export const timer = (id: string, endsInMs: number, overrides: Partial<Omit<KitchenTimer, 'ends_at'>> = {}) => ({
  id,
  step_id: `${CURRY}:3`,
  label_code: null,
  appliance: 'four',
  recipe_ids: [LASAGNES],
  state: 'running' as const,
  endsInMs,
  ...overrides,
})
type TimerShown = ReturnType<typeof timer>

/** Une fiche aux parts de la session (4), avec ses seuls ingrédients : ce que montre le dos d'une carte. */
export const sheet = (id: string, title: string, ingredients: RecipeSheet['ingredients']): RecipeSheet => ({
  id,
  title,
  image_id: null,
  provenance: 'added',
  version: 1,
  servings: 4,
  recipe_servings: 4,
  servings_origin: 'written',
  freezable: null,
  preference: { kind: null, version: 0 },
  times: { for_you: null, in_all: null },
  ingredients,
  steps: [],
  values: null,
  values_unknown: null,
})

type Schemas = components['schemas']
// Les gestes d'une étape (« Fait », « Passer ») et d'un minuteur (« Sorti », « + 5 min ») : ceux que l'écran envoie.
type GestureSent = Schemas['StepGesture'] | Schemas['TimerGesture']
type PauseSent = Schemas['PauseGesture']
type EndSchemas = components['schemas']
type ClaimSent = Schemas['StepClaim'] & { stepId: string }
type ProblemSent = components['schemas']['FailedStep'] | components['schemas']['MissingIngredient']
type Change = (who: string, overrides: Partial<KitchenShown>) => void
/** Ce que fait l'API d'un envoi : changer les écrans comme elle le ferait, et rendre un refus (sinon, elle accepte). */
type Answer<Sent> = (sent: Sent, change: Change) => Response | void

interface KitchenScript {
  /** L'écran de chaque cuisinier lu : `me` pour le sien, l'identifiant d'un cuisinier sans compte pour le sien. */
  screens: Record<string, KitchenShown>
  clockAheadMs?: number
  sheets?: RecipeSheet[]
  onGesture?: Answer<GestureSent>
  onCancellation?: Answer<Schemas['GestureCancellation']>
  onClaim?: Answer<ClaimSent>
  onProblem?: Answer<ProblemSent>
  onDeparture?: Answer<string>
  /** « Je suis là ! » de qui tient le téléphone. */
  onArrival?: Answer<void>
  /** Mains libres pris (`POST`) ou rendu (`DELETE`) : sans lui, cet appareil le prend toujours. */
  onHandsFree?: (method: 'POST' | 'DELETE') => Response | void | Promise<Response | void>
  onOutage?: Answer<string>
  /** « Le four est libre » ou « Je rallume le four » : sans lui, l'API le rend. */
  onReturn?: Answer<string>
  onTimer?: Answer<components['schemas']['CustomTimer']>
  /** « Pause » : sans lui, la session passe en pause. */
  onPause?: Answer<PauseSent>
  onResume?: Answer<null>
  /** Ce que l'arrêt demande, selon les recettes dites pas cuites ; sans lui, `404`. */
  stopPreview?: (notCooked: string[]) => EndSchemas['StopPreview'] | Response
  onStop?: Answer<EndSchemas['SessionStop']>
  onForcedFinish?: Answer<EndSchemas['ForcedFinish']>
  /** L'équipage de la session : un appareil dit pris n'y est plus disponible. */
  crew?: Crew
}

export interface KitchenRead {
  cookId: string | null
  ifNoneMatch: string | null
  status: number
}

/** Ce que l'API rend d'un geste accepté, selon son genre. */
function answerTo(gesture: GestureSent, at: string) {
  switch (gesture.kind) {
    case 'done':
    case 'skip':
      return { step_id: gesture.target_id, done_at: at }
    case 'out':
      return { kind: 'out', timer_id: gesture.target_id, outcome: 'applied', step_id: null, done_at: at, finished: null }
    case 'plus5':
      return { kind: 'plus5', timer_id: gesture.target_id, outcome: 'applied', ends_at: null }
  }
}

/** La fausse API de l'écran : `change` fait ce qu'un autre téléphone ferait, et l'`ETag` de cet écran change avec lui. */
export function fakeKitchen(
  server: SetupServer,
  {
    screens: start,
    clockAheadMs = 0,
    sheets = [],
    onGesture,
    onCancellation,
    onClaim,
    onProblem,
    onDeparture,
    onArrival,
    onHandsFree,
    onOutage,
    onReturn,
    onTimer,
    onPause,
    onResume,
    stopPreview,
    onStop,
    onForcedFinish,
    crew,
  }: KitchenScript,
) {
  const screens = new Map(Object.entries(start).map(([who, screen]) => [who, { screen, version: 1 }]))
  const reads: KitchenRead[] = []
  const sheetReads: string[] = []
  const gestures: GestureSent[] = []
  const cancellations: string[] = []
  const claims: ClaimSent[] = []
  const problems: ProblemSent[] = []
  const departures: string[] = []
  const arrivals: { idempotencyKey: string | null }[] = []
  /** Chaque prise (`POST`) et chaque rendu (`DELETE`) de mains libres, dans l'ordre où l'API les reçoit. */
  const handsFree: ('POST' | 'DELETE')[] = []
  const outages: string[] = []
  const returns: { appliance: string; idempotencyKey: string | null }[] = []
  const timersStarted: { body: components['schemas']['CustomTimer']; idempotencyKey: string | null }[] = []
  const pauses: PauseSent[] = []
  const resumptions: (string | null)[] = []
  const stopPreviews: string[][] = []
  const stops: { body: EndSchemas['SessionStop']; idempotencyKey: string | null }[] = []
  const forcedFinishes: { body: EndSchemas['ForcedFinish']; idempotencyKey: string | null }[] = []
  let crewNow = crew
  let crewReads = 0
  const serverNow = () => Date.now() + clockAheadMs
  const at = () => new Date(serverNow()).toISOString()
  const undoable = () => gestures.filter(({ kind, key }) => kind === 'done' && !cancellations.includes(key)).map(({ key }) => key)
  const change: Change = (who, overrides) => {
    const found = screens.get(who)
    if (found === undefined) throw new Error(`écran inconnu : ${who}`)
    screens.set(who, { screen: { ...found.screen, ...overrides }, version: found.version + 1 })
  }

  server.use(
    http.get(`${API}/household`, () => HttpResponse.json(foyerDe(SAM, LEA))),
    http.get(`${API}/cooking-sessions/:id/kitchen`, ({ request }) => {
      const cookId = new URL(request.url).searchParams.get('cook_id')
      const ifNoneMatch = request.headers.get('If-None-Match')
      const found = screens.get(cookId ?? 'me')
      if (found === undefined) {
        reads.push({ cookId, ifNoneMatch, status: 403 })
        return problem(403, 'geste_d_un_autre_compte')
      }
      const { timersIn = [], undoable_dones = undoable(), ...screen } = found.screen
      // Comme l'API, l'ETag suit le contenu : un « Fait » envoyé change les « Fait » annulables, pas la version de l'écran.
      const headers = { ETag: `"k${found.version}-${undoable_dones.join(',')}"` }
      const status = ifNoneMatch === headers.ETag ? 304 : 200
      reads.push({ cookId, ifNoneMatch, status })
      if (status === 304) return new HttpResponse(null, { status, headers })
      const now = serverNow()
      const timers = [
        ...screen.timers,
        ...timersIn.map(({ endsInMs, ...each }) => ({ ...each, ends_at: new Date(now + endsInMs).toISOString() })),
      ]
      return HttpResponse.json({ ...screen, timers, undoable_dones, server_now: new Date(now).toISOString() } satisfies Kitchen, { headers })
    }),
    http.get(`${API}/recipes/:id`, ({ params, request }) => {
      sheetReads.push(`${String(params.id)}?${new URL(request.url).searchParams.toString()}`)
      const found = sheets.find((each) => each.id === params.id)
      return found === undefined ? problem(404, 'recette_introuvable') : HttpResponse.json(found)
    }),
    http.post(`${API}/cooking-sessions/:id/gestures`, async ({ request }) => {
      const gesture = (await request.json()) as GestureSent | PauseSent
      if (gesture.kind === 'pause') {
        pauses.push(gesture)
        const refused = onPause?.(gesture, change)
        if (refused !== undefined) return refused
        if (onPause === undefined) change('me', { session_state: 'paused' })
        return HttpResponse.json({ kind: 'pause', outcome: 'applied', paused_at: at() })
      }
      gestures.push(gesture)
      return onGesture?.(gesture, change) ?? HttpResponse.json(answerTo(gesture, at()))
    }),
    http.post(`${API}/cooking-sessions/:id/gesture-cancellations`, async ({ request }) => {
      const cancellation = (await request.json()) as Schemas['GestureCancellation']
      cancellations.push(cancellation.key)
      const done = gestures.find((gesture) => gesture.key === cancellation.key)
      if (done === undefined) return problem(404, 'geste_introuvable')
      return onCancellation?.(cancellation, change) ?? HttpResponse.json({ step_id: done.target_id, cancelled_at: at() })
    }),
    http.post(`${API}/cooking-sessions/:id/steps/:stepId/claims`, async ({ params, request }) => {
      const claim = { ...((await request.json()) as Schemas['StepClaim']), stepId: String(params.stepId) }
      claims.push(claim)
      return onClaim?.(claim, change) ?? HttpResponse.json({ step_id: claim.stepId })
    }),
    http.post(`${API}/cooking-sessions/:id/problems`, async ({ request }) => {
      const sent = (await request.json()) as ProblemSent
      problems.push(sent)
      const answer = { step_id: sent.step_id, choice: sent.choice, redo: [], dropped_recipe_ids: [], state: 'cooking', finished: null }
      return onProblem?.(sent, change) ?? HttpResponse.json(answer)
    }),
    http.post(`${API}/cooking-sessions/:id/cooks/:cookId/departures`, ({ params }) => {
      const cookId = String(params.cookId)
      departures.push(cookId)
      return onDeparture?.(cookId, change) ?? HttpResponse.json({ cook_id: cookId, present: false, outcome: 'applied', state: 'cooking' })
    }),
    http.post(`${API}/cooking-sessions/:id/arrivals`, ({ request }) => {
      arrivals.push({ idempotencyKey: request.headers.get('Idempotency-Key') })
      return onArrival?.(undefined, change) ?? HttpResponse.json({ cook_id: MY_COOK, present: true, outcome: 'applied', state: 'cooking' })
    }),
    http.post(`${API}/cooking-sessions/:id/hands-free`, async () => {
      handsFree.push('POST')
      const taken = handsFree.filter((method) => method === 'POST').length === 1 ? 'taken' : 'renewed'
      const expiresAt = new Date(serverNow() + 60_000).toISOString()
      return (await onHandsFree?.('POST')) ?? HttpResponse.json({ outcome: taken, expires_at: expiresAt })
    }),
    http.delete(`${API}/cooking-sessions/:id/hands-free`, async () => {
      handsFree.push('DELETE')
      return (await onHandsFree?.('DELETE')) ?? HttpResponse.json({ outcome: 'released' })
    }),
    http.get(`${API}/cooking-sessions/:id/crew`, () => {
      crewReads += 1
      return crewNow === undefined ? problem(404, 'session_introuvable') : HttpResponse.json(crewNow)
    }),
    http.post(`${API}/cooking-sessions/:id/appliance-outages`, async ({ request }) => {
      const { appliance } = (await request.json()) as components['schemas']['ApplianceOutage']
      outages.push(appliance)
      if (crewNow !== undefined) {
        const appliances = crewNow.appliances.map((each) => (each.code === appliance ? { ...each, available: false } : each))
        crewNow = { ...crewNow, appliances }
      }
      return onOutage?.(appliance, change) ?? HttpResponse.json({ appliance, outcome: 'applied' })
    }),
    http.post(`${API}/cooking-sessions/:id/appliance-returns`, async ({ request }) => {
      const { appliance } = (await request.json()) as components['schemas']['ApplianceOutage']
      returns.push({ appliance, idempotencyKey: request.headers.get('Idempotency-Key') })
      if (crewNow !== undefined) {
        const appliances = crewNow.appliances.map((each) => (each.code === appliance ? { ...each, available: true } : each))
        crewNow = { ...crewNow, appliances }
      }
      return onReturn?.(appliance, change) ?? HttpResponse.json({ appliance, outcome: 'applied' })
    }),
    http.post(`${API}/cooking-sessions/:id/timers`, async ({ request }) => {
      const sent = (await request.json()) as components['schemas']['CustomTimer']
      timersStarted.push({ body: sent, idempotencyKey: request.headers.get('Idempotency-Key') })
      const ends_at = new Date(serverNow() + sent.minutes * 60_000).toISOString()
      return (
        onTimer?.(sent, change) ??
        HttpResponse.json({ id: sent.id, minutes: sent.minutes, label_code: sent.label_code ?? null, started_at: at(), ends_at }, { status: 201 })
      )
    }),
    http.post(`${API}/cooking-sessions/:id/resumptions`, ({ request }) => {
      resumptions.push(request.headers.get('Idempotency-Key'))
      return onResume?.(null, change) ?? HttpResponse.json({ state: 'cooking', finished: null })
    }),
    http.get(`${API}/cooking-sessions/:id/stop-preview`, ({ request }) => {
      const notCooked = new URL(request.url).searchParams.getAll('not_cooked')
      stopPreviews.push(notCooked)
      const preview = stopPreview?.(notCooked)
      if (preview === undefined) return problem(404, 'session_introuvable')
      return preview instanceof Response ? preview : HttpResponse.json(preview)
    }),
    http.post(`${API}/cooking-sessions/:id/stops`, async ({ request }) => {
      const sent = (await request.json()) as EndSchemas['SessionStop']
      stops.push({ body: sent, idempotencyKey: request.headers.get('Idempotency-Key') })
      const someCooked = Object.values(sent.cooked).some(Boolean)
      return onStop?.(sent, change) ?? HttpResponse.json({ state: someCooked ? 'to_store' : 'stopped', finished: null })
    }),
    http.post(`${API}/cooking-sessions/:id/forced-finishes`, async ({ request }) => {
      const sent = (await request.json()) as EndSchemas['ForcedFinish']
      forcedFinishes.push({ body: sent, idempotencyKey: request.headers.get('Idempotency-Key') })
      const someCooked = Object.values(sent.cooked).some(Boolean)
      return onForcedFinish?.(sent, change) ?? HttpResponse.json({ state: someCooked ? 'to_store' : 'stopped', finished: null })
    }),
  )

  return {
    reads,
    sheetReads,
    gestures,
    cancellations,
    claims,
    problems,
    departures,
    arrivals,
    handsFree,
    outages,
    returns,
    timersStarted,
    pauses,
    resumptions,
    stopPreviews,
    stops,
    forcedFinishes,
    /** Combien de fois l'équipage a été lu. */
    crewReads: () => crewReads,
    change,
  }
}
