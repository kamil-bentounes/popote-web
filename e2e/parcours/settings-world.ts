import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'
import { QUIET_POPOTE } from '../aides/popote.ts'

/*
 * Le monde des scénarios « Foyer et réglages » (spec § 16) : une seule API simulée, avec son état, que partagent les navigateurs de Sam et
 * de Léa ; ce que l'un écrit, l'autre le lit à sa requête suivante. Le service de notifications est celui de ce monde : un essai arrive dans
 * la boîte de l'appareil (`inbox`). Les réponses suivent `src/api/schema.d.ts` ; les routes encore hors du contrat (l'état des cartes,
 * popote-api #770, la cuisine, ce que Popote a retenu, ses services, ce que mange chacun) suivent les formes que le front a recopiées de
 * leurs branches (`src/api/ressources/`), reprises ici. Le monde garde chaque requête reçue (`requests`) : les critères 17 et 27 y cherchent
 * ce qui part. Popote y est l'assistant aux réponses fixées du plan (Q10) : une réponse écrite d'avance par phrase (`FIXED_ANSWERS`).
 */

type Schemas = components['schemas']
type Thread = Schemas['Thread']
type Segment = Schemas['ThreadMessage']['segments'][number]
type DatedGoal = Schemas['DatedGoal']
type PushWorld = Schemas['Monde']
interface Appliance {
  code: string
  owned: boolean
  capacity: number | null
  default_capacity: number
}
interface UnitWeight {
  id: string
  genre: 'unit_weight'
  scope: 'household'
  food_id: string
  food_name: string
  unit: string
  grams: number
  kind: 'piece' | 'container'
  in_use: boolean
}

/** Le premier jour du monde (Paris) ; un objectif changé après le premier vaut le lendemain. */
export const TODAY = '2026-11-20'
const nextDay = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
const BOUNDS: Schemas['GoalBounds'] = { energy_kcal: { min: 1200, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } }
/** Une clé publique de serveur bien formée (65 octets, base64url) : le faux service de push n'en vérifie que la forme. */
export const PUSH_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url')
const TESTS_PER_HOUR = 5
const TEST_NOTIFICATION = 'Notification d’essai : Popote peut te prévenir sur cet appareil.'
const WORLDS: readonly PushWorld[] = ['fridge', 'week', 'budget', 'household']
const PROBLEM = 'application/problem+json'
const RETENTION: Schemas['DataRetention'] = {
  items: [
    { thing: 'meals_and_settings', duration: { unit: 'until_account_deletion', value: null }, on_account_deletion: 'erased_now', in_backups_days: 30 },
    { thing: 'bank_operations', duration: { unit: 'months', value: 12 }, on_account_deletion: 'stays_with_household', in_backups_days: null },
    { thing: 'sent_notifications', duration: { unit: 'days', value: 30 }, on_account_deletion: 'erased_now', in_backups_days: null },
  ],
}
/** Le code de preuve que reçoit la personne par mail : ce monde n'en envoie qu'un. */
export const PROOF_CODE = '482913'
const POPOTE_KNOWS: Schemas['PopoteKnows'] = {
  read_in_app: ['first_name', 'my_goals', 'my_meals', 'other_member_day', 'week', 'fridge', 'shopping', 'recipes', 'facts', 'allergies'],
  sent_to_provider: {
    data: ['my_goals', 'my_meals', 'other_member_day', 'week', 'fridge', 'shopping', 'recipes', 'facts', 'photos', 'voice'],
    free_text: true,
    never: ['first_name', 'email_address', 'household_name', 'weight'],
  },
  services: [{ name: 'Modèles du Nord', location: 'États-Unis', kept: 'rien au-delà de 30 jours', may_train: false, human_review: false, used_for: ['answer'] }],
}
/** La limite de Popote, celle du foyer : la même pour Sam et Léa. Le retour du jour, 6 h à Paris, est 5 h UTC en hiver. */
const ASSISTANT_LIMIT: Schemas['AssistantLimit'] = {
  available: true,
  mode: 'normal',
  cause: null,
  back_at: null,
  remaining_day_pct: 62,
  remaining_month_pct: 18,
  day_back_at: '2026-11-21T05:00:00Z',
  month_back_at: '2026-12-01T05:00:00Z',
  warn_below_pct: 20,
}
const REPORTS_PER_DAY = 10
const OPEN_REPORTS = 5
const WORDS_PER_REPORT = 20
const appliance = (code: string, capacity: number | null, defaultCapacity = 1): Appliance => ({ code, owned: capacity !== null, capacity, default_capacity: defaultCapacity })
const food = (name: string, protein: number, unit = 'g', unitWeight = 1): Schemas['EditableFood'] => ({
  id: randomUUID(),
  name,
  per_100g: { kcal: 100, protein_g: protein },
  unit,
  unit_g: unitWeight,
  source: 'manual',
  version: 1,
  eligible_as_supplement: protein > 0,
})
const unitWeight = (foodName: string, unit: string, grams: number, kind: UnitWeight['kind']): UnitWeight => ({
  id: randomUUID(),
  genre: 'unit_weight',
  scope: 'household',
  food_id: randomUUID(),
  food_name: foodName,
  unit,
  grams,
  kind,
  in_use: false,
})
const knownFact = (ownerId: string | null, category: Schemas['Fact']['category'], label: string, value: Schemas['Fact']['value'] = null): KnownFact => ({
  ownerId,
  fact: { id: randomUUID(), version: 1, scope: ownerId === null ? 'foyer' : 'moi', category, food_id: value === null ? randomUUID() : null, value, label, review_at: '2099-01-01T00:00:00Z' },
})
const habit = (name: string, foodName: string): Schemas['Habit'] => ({
  id: randomUUID(),
  version: 1,
  name,
  last_used_at: null,
  items: [{ food_id: randomUUID(), name: foodName, unit: 'g', step: 5, usual_quantity: 150, available: true }],
})

/**
 * Ce que Popote répond à une phrase (le texte du tour, au mot près) : son texte, un bouton vers un écran, un réglage à valider. Le
 * réglage n'a qu'un genre ici, les objectifs, et ne change rien avant « Valider ».
 */
interface FixedAnswer {
  segments: Segment[]
  action?: Schemas['GoAction']
  goals?: { energy_kcal: number; protein_g: number }
}
const FIXED_ANSWERS: Readonly<Record<string, FixedAnswer>> = {
  'mets-moi 2 200 kcal': {
    segments: [{ t: 'txt', v: 'Voilà ce que je change. Touche « Valider » si c’est bon.' }],
    goals: { energy_kcal: 2200, protein_g: 160 },
  },
  oui: { segments: [{ t: 'txt', v: 'Pour régler, touche « Valider » sous le récapitulatif.' }] },
  'supprime mon compte': {
    segments: [{ t: 'txt', v: 'Ça se décide sur l’écran, pas ici.' }],
    action: { type: 'go', screen: '/compte/supprimer', title: 'Supprimer mon compte', params: {} },
  },
  // Un appareil est un réglage du foyer, qui se fait à l'écran : pas de bloc (spec § 9.4).
  'on a un autocuiseur': {
    segments: [{ t: 'txt', v: 'Les appareils se règlent sur l’écran de la cuisine.' }],
    action: { type: 'go', screen: '/reglages/cuisine', title: 'Mes appareils', params: {} },
  },
  'je fais 82 kg, perdre un peu': {
    segments: [{ t: 'txt', v: 'Je peux t’aider à choisir tes objectifs.' }],
    action: { type: 'go', screen: '/reglages/objectifs', title: 'Aide-moi à choisir', params: {} },
  },
}
const ANY_OTHER_ANSWER: FixedAnswer = { segments: [{ t: 'txt', v: 'C’est noté.' }] }

interface Person {
  id: string
  firstName: string
  email: string
  role: 'owner' | 'member'
  colorSlot: number
  inHousehold: boolean
  current: DatedGoal | null
  pending: DatedGoal | null
  pushSettings: Map<PushWorld, boolean>
  testsSentAt: number[]
  speaksReplies: boolean
  /** Une preuve récente, que demande la lecture de ses données. */
  proved: boolean
}

/** Un fait que Popote a retenu en parlant : à la personne (`ownerId`), ou au foyer (`null`). */
interface KnownFact {
  ownerId: string | null
  fact: Schemas['Fact']
}

/** Un signalement tel que son auteur le lit, à qui il est, et le type de son image tel que l'API l'a reçu. */
interface Report {
  personId: string
  detail: Schemas['Signalement']
  fixedUnseen: boolean
  imageType: string | null
}
const isOpen = ({ detail: { state } }: Report) => state === 'received' || state === 'seen'
/** La ligne de « Mes signalements » : le début du texte seulement. */
const line = ({ detail: { id, text, state, created_at, state_at }, fixedUnseen }: Report): Schemas['LigneDeSignalement'] => ({
  id,
  text_start: text?.slice(0, 80) ?? null,
  state,
  created_at,
  state_at,
  fixed_unseen: fixedUnseen,
})

interface Subscription {
  id: string
  personId: string
  device: Device
  createdAt: string
}

/** Un navigateur et la personne qui l'a en main. `browser` et `os` sont ceux que l'API lit de ses en-têtes. */
export interface Device {
  readonly browser: Schemas['AbonnementPush']['browser']
  readonly os: Schemas['AbonnementPush']['os']
  personId: string
}

export interface SeenRequest {
  method: string
  url: string
  headers: Record<string, string>
  body: string | null
}

interface Reply {
  status: number
  json?: unknown
  headers?: Record<string, string>
}

const problem = (status: number, code: string, detail: string, extra: object = {}): Reply => ({ status, json: { title: code, code, detail, status, ...extra } })
const REPORT_NOT_FOUND = problem(404, 'introuvable', 'Ce signalement n’existe pas.')
const perMeal = (energy: number, protein: number): Schemas['PerMeal'] => ({ energy_kcal: Math.round((energy * 0.35) / 10) * 10, protein_g: Math.round(protein * 0.35) })
const inBounds = ({ min, max, step }: Schemas['GoalBound'], value: number) => Number.isInteger(value) && value >= min && value <= max && (value - min) % step === 0

export class SettingsWorld {
  readonly requests: SeenRequest[] = []
  private readonly people: Person[] = []
  private readonly subscriptions: Subscription[] = []
  private readonly inboxes = new Map<Device, string[]>()
  private household = { id: randomUUID(), customName: null as string | null, nameVersion: 0 }
  private day = TODAY
  private kitchen = {
    version: 1,
    configured: true,
    appliances: [appliance('four', 2, 2), appliance('plaques', 4, 4), appliance('micro_ondes', null)],
    supplement: null as { food_id: string; name: string; protein_100g: number } | null,
  }
  /** « Nos produits » : ce que le foyer a appris. */
  private foods = [food('Blanc de poulet', 25), food('Skyr', 10, 'pot', 125)]
  /** Ce que Popote a retenu du foyer, et ce que chaque oubli a retiré, le temps d'« Annuler ». */
  private remembered = [unitWeight('Yaourt nature', 'pot', 125, 'container'), unitWeight('Banane', 'pièce', 120, 'piece')]
  private readonly forgettings = new Map<string, UnitWeight[]>()
  /** « De toi » : chacun ses faits et ses habitudes ; ceux du foyer, tout le monde les lit. */
  private facts: KnownFact[] = []
  private habits: { ownerId: string; habit: Schemas['Habit'] }[] = []
  private readonly reports: Report[] = []
  private assistantLimit = ASSISTANT_LIMIT
  /** Les fils avec Popote, et à qui chacun est. */
  private readonly threads: { ownerId: string; thread: Thread }[] = []

  /** Sam, propriétaire, et Léa, membre : le foyer de deux de la spec. `goals: false` les laisse sans objectifs. */
  constructor({ goals = true }: { goals?: boolean } = {}) {
    this.addPerson('Sam', 'sam@exemple.fr', 'owner', 1, goals ? { energy_kcal: 2400, protein_g: 160, effective_from: '2026-11-01' } : null)
    this.addPerson('Léa', 'lea@exemple.fr', 'member', 2, goals ? { energy_kcal: 2000, protein_g: 110, effective_from: '2026-11-01' } : null)
    const [sam, lea] = this.people as [Person, Person]
    this.facts = [
      knownFact(sam.id, 'n_aime_pas', 'N’aime pas : Champignon de Paris'),
      knownFact(lea.id, 'n_aime_pas', 'N’aime pas : Poivron'),
      knownFact(null, 'rythme', 'Cuisine le week-end', 'cuisine_le_week_end'),
    ]
    this.habits = [
      { ownerId: sam.id, habit: habit('Mon dessert', 'Skyr') },
      { ownerId: lea.id, habit: habit('Petit-déjeuner de Léa', 'Flocons d’avoine') },
    ]
  }

  get sam() {
    return this.people[0]!.id
  }

  get lea() {
    return this.people[1]!.id
  }

  /** Les notifications arrivées sur ce navigateur, dans l'ordre. */
  inbox(device: Device): readonly string[] {
    return this.inboxes.get(device) ?? []
  }

  goalsOf(personId: string) {
    const { current, pending } = this.person(personId)
    return { current, pending }
  }

  /** Les codes des appareils que le foyer a, dans l'ordre du catalogue. */
  ownedAppliances() {
    return this.kitchen.appliances.filter(({ owned }) => owned).map(({ code }) => code)
  }

  /** Minuit passe à Paris : l'objectif qui attendait ce jour devient celui du jour. */
  passMidnight() {
    this.day = nextDay(this.day)
    for (const person of this.people) {
      if (person.pending?.effective_from !== this.day) continue
      person.current = person.pending
      person.pending = null
    }
  }

  /** Le foyer a épuisé le compteur du jour (critère 35) : Popote se repose jusqu'à 6 h demain, le mois garde 40 %. */
  reachDayLimit() {
    this.assistantLimit = {
      ...ASSISTANT_LIMIT,
      available: false,
      mode: 'rest',
      cause: 'day',
      back_at: ASSISTANT_LIMIT.day_back_at,
      remaining_day_pct: 0,
      remaining_month_pct: 40,
    }
  }

  /** Le service de notifications répond 404 ou 410 à un envoi vers ce navigateur : l'API retire son abonnement, sans rien envoyer d'autre. */
  refuseDeliveriesTo(device: Device) {
    const index = this.subscriptions.findIndex((subscription) => subscription.device === device)
    if (index >= 0) this.subscriptions.splice(index, 1)
  }

  /** Léa quitte le foyer : sa place se libère. */
  leave(personId: string) {
    this.person(personId).inHousehold = false
  }

  /** Les signalements de cette personne, le plus récent d'abord, tels que l'API les a reçus. */
  reportsOf(personId: string): readonly Report[] {
    return this.reports.filter((report) => report.personId === personId)
  }

  /** Des signalements faits plus tôt dans la journée, depuis l'aide d'un téléphone, dans cet état et avec autant de mots. */
  fileReports(personId: string, count: number, { state = 'received', words = 0 }: { state?: Schemas['Signalement']['state']; words?: number } = {}) {
    for (let index = 1; index <= count; index += 1) {
      const sent = { id: randomUUID(), text: `Le minuteur n’a pas sonné (${index})`, screen: 'reglages/aide', app_version: 'abc123' }
      const report = this.newReport(personId, sent, { browser: 'chrome', os: 'android' })
      report.detail.state = state
      report.detail.messages = Array.from({ length: words }, (_, word) => ({ id: randomUUID(), author: 'person', body: `Encore (${word + 1})`, created_at: this.now }))
      this.reports.unshift(report)
    }
  }

  /** Celui qui répare Popote passe ce signalement à « Réparé » ou « Fermé ». */
  settleReport(id: string, state: 'fixed' | 'closed') {
    const report = this.reports.find(({ detail }) => detail.id === id)!
    // L'image part avec le passage à Réparé ou Fermé, comme dans l'API.
    Object.assign(report.detail, { state, state_at: this.now, has_image: false })
    report.imageType = null
    report.fixedUnseen = state === 'fixed'
  }

  async connect(context: BrowserContext, device: Device) {
    await context.route('**/api/**', async (route) => {
      const request = route.request()
      this.requests.push({ method: request.method(), url: request.url(), headers: await request.allHeaders(), body: request.postData() })
      const { status, json, headers } = this.answer(device, request)
      await route.fulfill({ status, headers, contentType: status >= 400 ? PROBLEM : 'application/json', body: json === undefined ? '' : JSON.stringify(json) })
    })
  }

  private answer(device: Device, request: Request): Reply {
    const me = this.person(device.personId)
    const path = new URL(request.url()).pathname.replace('/api/v1', '')
    const body = (request.headers()['content-type']?.startsWith('application/json') ? request.postDataJSON() : {}) as Record<string, unknown>
    const route = `${request.method()} ${path}`
    const [, memberId] = /^\/household\/members\/([^/]+)\//.exec(path) ?? []
    const [, subscriptionId] = /^\/me\/push-subscriptions\/([^/]+)/.exec(path) ?? []
    const [, world] = /^\/me\/push-settings\/([^/]+)$/.exec(path) ?? []
    const [, appliance] = /^\/household\/kitchen\/appliances\/([^/]+)$/.exec(path) ?? []
    const [, genre] = /^\/me\/remembered\/([^/]+)$/.exec(path) ?? []
    const [, forgettingId] = /^\/me\/forgettings\/([^/]+)$/.exec(path) ?? []
    const [, foodId] = /^\/foods\/([^/]+)$/.exec(path) ?? []
    const [, reportId] = /^\/me\/bug-reports\/([^/]+)/.exec(path) ?? []
    const [, factId] = /^\/assistant\/faits\/([^/]+)$/.exec(path) ?? []
    const [, habitId] = /^\/me\/habits\/([^/]+)$/.exec(path) ?? []
    const [, threadId] = /^\/threads\/([^/]+)/.exec(path) ?? []
    const [, blockId] = /^\/threads\/[^/]+\/blocks\/([^/]+)\/validations$/.exec(path) ?? []

    if (route === 'GET /me') return { status: 200, json: this.describe(me) }
    if (route === 'GET /me/today') return { status: 200, json: this.today(me) }
    if (route === 'GET /me/settings') return { status: 200, json: this.settings(me, device) }
    if (route === 'GET /cooking/state') return { status: 200, json: { bubble: { situation: 'nothing' }, ringing: [], sessions: [] } }
    if (route === 'GET /me/goals') return { status: 200, json: this.goals(me) }
    if (route === 'GET /me/goals/preview') return { status: 200, json: this.preview(new URL(request.url()).searchParams) }
    if (route === 'POST /me/goal-changes') return this.changeGoals(me, body)
    if (route === 'GET /push-config') return { status: 200, json: { enabled: true, public_key: PUSH_PUBLIC_KEY } satisfies Schemas['ConfigurationPush'] }
    if (route === 'GET /me/push-subscriptions') return { status: 200, json: this.subscriptionsOf(me, device) }
    if (route === 'POST /me/push-subscriptions') return this.subscribe(device)
    if (route === 'GET /me/push-settings') return { status: 200, json: { items: WORLDS.map((name) => ({ world: name, enabled: me.pushSettings.get(name)! })) } }
    if (request.method() === 'PUT' && world) return this.setPushSetting(me, world as PushWorld, body)
    if (request.method() === 'DELETE' && subscriptionId) return this.unsubscribe(me, subscriptionId)
    if (path.endsWith('/test-notifications') && subscriptionId) return this.sendTest(me, subscriptionId)
    if (path.endsWith('/deliveries') && subscriptionId) return { status: 200, json: { items: this.deliveries(subscriptionId) } }
    if (route === 'GET /me/data-retention') return { status: 200, json: RETENTION }
    if (route === 'GET /me/preferences') return { status: 200, json: { device: { hands_free: false }, person: { speak_replies: me.speaksReplies } } satisfies Schemas['Preferences'] }
    if (route === 'PUT /me/preferences/speak_replies') return this.setSpeakReplies(me, body)
    if (route === 'GET /me/popote-knows') return { status: 200, json: POPOTE_KNOWS }
    if (route === 'GET /assistant/faits') return { status: 200, json: { facts: this.factsOf(me).map(({ fact }) => fact) } }
    if (route === `DELETE /assistant/faits/${factId}`) return this.forgetFact(me, factId!)
    if (route === 'GET /me/habits') return { status: 200, json: { items: this.habits.filter(({ ownerId }) => ownerId === me.id).map(({ habit }) => habit), next_cursor: null } }
    if (route === `DELETE /me/habits/${habitId}`) return this.forgetHabit(me, request, habitId!)
    if (route === 'POST /me/passkey-challenges') return problem(409, 'aucune_cle', 'Pas de clé sur ce compte.')
    if (route === 'POST /me/reauthentication-codes') return { status: 202, json: { code_request_id: 'preuve-1', resend_after_s: 60 } }
    if (route === 'POST /me/reauthentication') return this.prove(me, body)
    if (path.startsWith('/me/export')) return this.exportOf(me, path)
    if (route === 'GET /me/sessions') return { status: 200, json: this.sessionsOf(device) }
    if (route === 'GET /me/bug-reports') return { status: 200, json: { items: this.reportsOf(me.id).map(line), next_cursor: null } }
    if (route === 'POST /me/bug-reports') return this.fileReport(me, device, body)
    if (route === 'POST /me/bug-report-views') return this.seeFixedReports(me)
    if (route === `GET /me/bug-reports/${reportId}`) return this.reportOf(me, reportId!)
    if (route === `POST /me/bug-reports/${reportId}/words`) return this.addWord(me, reportId!, body)
    if (route === `PUT /me/bug-reports/${reportId}/image`) return this.attachImage(me, reportId!, request)
    if (!me.inHousehold) return problem(403, 'aucun_foyer', 'Tu n’as plus de foyer.')
    if (route === 'GET /household') return { status: 200, json: this.describeHousehold(me) }
    if (route === 'GET /assistant/limite') return { status: 200, json: this.assistantLimit }
    if (route === 'GET /household/food-preferences') return { status: 200, json: { members: this.foodPreferences(me) } }
    if (route === 'PATCH /household') return this.rename(request, body)
    if (route === `GET /household/members/${memberId}/goals`) return this.memberGoals(memberId!)
    if (route === `PUT /household/members/${memberId}/color`) return this.setColor(memberId!, body)
    if (route === 'GET /household/kitchen') return { status: 200, json: this.kitchen }
    if (route === `PUT /household/kitchen/appliances/${appliance}`) return this.setAppliance(request, appliance!, body)
    if (route === 'PUT /household/kitchen/supplement') return this.setSupplement(request, body)
    if (route === 'GET /me/placement-settings') return { status: 200, json: { fill_meals: { dinner: true, lunch: false } } satisfies Schemas['PlacementSettings'] }
    if (route === 'GET /foods') return { status: 200, json: { items: this.foods, next_cursor: null } }
    if (route === `DELETE /foods/${foodId}`) return this.removeFood(request, foodId!)
    if (route === 'GET /me/remembered') return { status: 200, json: this.rememberedSummary() }
    if (route === `GET /me/remembered/${genre}`) return { status: 200, json: { items: genre === 'unit_weight' ? this.remembered : [], next_cursor: null } }
    if (route === 'POST /me/forgettings') return this.forget(body)
    if (route === `DELETE /me/forgettings/${forgettingId}`) return this.undoForgetting(forgettingId!)
    if (route === 'GET /threads') return { status: 200, json: { items: this.threadsOf(me), next_cursor: null } satisfies Schemas['Page_ThreadSummary_'] }
    if (route === 'POST /threads') return this.openThread(me)
    if (route === `GET /threads/${threadId}`) return this.threadReply(me, threadId!, (thread) => ({ status: 200, json: thread }))
    if (route === `POST /threads/${threadId}/messages`) return this.threadReply(me, threadId!, (thread) => this.playTurn(me, thread, body))
    if (route === `POST /threads/${threadId}/blocks/${blockId}/validations`) return this.threadReply(me, threadId!, (thread) => this.validateBlock(me, thread, blockId!, body))
    const popote = QUIET_POPOTE[new URL(request.url()).pathname]
    if (popote !== undefined) return { status: 200, json: popote }
    return problem(404, 'introuvable', `${route} n’existe pas dans ce monde.`)
  }

  private addPerson(firstName: string, email: string, role: Person['role'], colorSlot: number, current: DatedGoal | null) {
    this.people.push({
      id: randomUUID(),
      firstName,
      email,
      role,
      colorSlot,
      inHousehold: true,
      current,
      pending: null,
      pushSettings: new Map(WORLDS.map((name) => [name, true])),
      testsSentAt: [],
      speaksReplies: false,
      proved: false,
    })
  }

  private person(id: string) {
    const person = this.people.find((candidate) => candidate.id === id)
    if (!person) throw new Error(`personne inconnue : ${id}`)
    return person
  }

  private members() {
    return this.people.filter((person) => person.inHousehold)
  }

  private householdName() {
    return this.household.customName ?? this.members().map((person) => person.firstName).join(' et ')
  }

  private describe(me: Person): Schemas['Moi'] {
    const other = this.people.find((person) => person !== me)
    return {
      id: me.id,
      email: me.email,
      display_name: me.firstName,
      household: me.inHousehold ? { id: this.household.id, name: this.householdName() } : null,
      role: me.inHousehold ? me.role : null,
      left_household_at: me.inHousehold ? null : `${this.day}T09:00:00Z`,
      left_reason: me.inHousehold ? null : 'left',
      other_member_first_name: other?.firstName ?? null,
      scheduled_deletion_at: null,
    }
  }

  private describeHousehold(me: Person): Schemas['Foyer'] {
    return {
      id: this.household.id,
      name: this.householdName(),
      custom_name: this.household.customName,
      name_version: this.household.nameVersion,
      seats: 2,
      members: this.members().map((person) => ({ id: person.id, first_name: person.firstName, role: person.role, is_me: person === me, color_slot: person.colorSlot })),
    }
  }

  /** Personne n'a encore rien dit de ce qu'il mange. */
  private foodPreferences(me: Person) {
    return this.members().map((person) => ({
      member_id: person.id,
      first_name: person.firstName,
      is_me: person === me,
      vegetarian: false,
      more_protein: false,
      allergies: { consented: false, allergens: [] },
    }))
  }

  private today(me: Person) {
    const { current } = me
    return {
      ...AUJOURDHUI,
      day: this.day,
      person: { first_name: me.firstName, color_slot: me.colorSlot },
      journey: { goals_set: current !== null, energy: { value: 1240, goal: current?.energy_kcal ?? null }, protein: { value: 68, goal: current?.protein_g ?? null } },
    }
  }

  private goals(me: Person): Schemas['MyGoals'] {
    const latest = me.pending ?? me.current
    return {
      bounds: BOUNDS,
      current: me.current,
      pending: me.pending,
      latest,
      per_meal: latest && perMeal(latest.energy_kcal, latest.protein_g),
      first_time: me.current === null,
      effective_from_next: me.current === null ? this.day : nextDay(this.day),
      version: 'v1',
    }
  }

  private preview(query: URLSearchParams): Schemas['GoalPreview'] {
    return { per_meal: perMeal(Number(query.get('energy_kcal')), Number(query.get('protein_g'))) }
  }

  /** Le premier objectif vaut dès aujourd'hui ; les suivants, demain, et le dernier remplace celui qui attendait. */
  private changeGoals(me: Person, body: Record<string, unknown>): Reply {
    const energy = Number(body.energy_kcal)
    const protein = Number(body.protein_g)
    if (!inBounds(BOUNDS.energy_kcal, energy)) return problem(422, 'objectif_hors_bornes', 'Entre 1 200 et 4 000 kcal.', { errors: [{ pointer: '/energy_kcal' }] })
    if (!inBounds(BOUNDS.protein_g, protein)) return problem(422, 'objectif_hors_bornes', 'Entre 40 et 250 g.', { errors: [{ pointer: '/protein_g' }] })
    const effectiveFrom = me.current === null ? this.day : nextDay(this.day)
    if (body.effective_from !== effectiveFrom) return problem(409, 'date_d_effet_changee', 'Le jour d’effet a changé.')
    const goal = { energy_kcal: energy, protein_g: protein, effective_from: effectiveFrom }
    if (me.current === null) me.current = goal
    else me.pending = goal
    return { status: 200, json: { outcome: 'done', effective_from: effectiveFrom, patch: { cards: { goals: this.goalsCard(me) }, server_now: this.now } } }
  }

  private memberGoals(memberId: string): Reply {
    const member = this.person(memberId)
    const today: Schemas['MemberDay'] = {
      day: this.day,
      energy: { value: 980, goal: member.current?.energy_kcal ?? null },
      protein: { value: 52, goal: member.current?.protein_g ?? null },
    }
    return { status: 200, json: { current: member.current, pending: member.pending, today } satisfies Schemas['MemberGoals'] }
  }

  private goalsCard(me: Person): Schemas['GoalsCard'] {
    const latest = me.pending ?? me.current
    return {
      state: latest === null ? 'to_set' : 'set',
      energy_kcal: latest?.energy_kcal ?? null,
      protein_g: latest?.protein_g ?? null,
      pending: me.pending && { effective_from: me.pending.effective_from },
    }
  }

  /** L'état des cartes (R1), dans la forme de popote-api #770. */
  private settings(me: Person, device: Device) {
    const mine = this.subscriptions.filter((subscription) => subscription.personId === me.id)
    const notifications = mine.some((subscription) => subscription.device === device) ? 'this_device' : mine.length > 0 ? 'other_device' : 'off'
    const goals = me.inHousehold ? this.goalsCard(me) : null
    const help = this.helpCard(me)
    return {
      cards: {
        goals,
        notifications: { state: notifications, devices_activated: mine.length },
        kitchen: me.inHousehold ? { state: 'set', appliances: this.ownedAppliances(), supplement: this.kitchen.supplement } : null,
        household: me.inHousehold ? { state: this.members().length === 2 ? 'two' : 'alone' } : null,
        popote: null,
        help,
      },
      dots: {
        to_set: [...(goals?.state === 'to_set' ? ['goals'] : []), ...(notifications === 'off' ? ['notifications'] : [])],
        green: help.fixed_unseen > 0 ? ['help'] : [],
      },
    }
  }

  private subscriptionsOf(me: Person, device: Device): Schemas['Page_AbonnementPush_'] {
    const items = this.subscriptions
      .filter((subscription) => subscription.personId === me.id)
      .map(({ id, device: owner, createdAt }) => ({ id, browser: owner.browser, os: owner.os, created_at: createdAt, current: owner === device }))
    return { items, next_cursor: null }
  }

  /** Un abonnement par navigateur : le même appareil qui se réabonne remplace le sien. */
  private subscribe(device: Device): Reply {
    const existing = this.subscriptions.find((subscription) => subscription.device === device)
    if (existing) return { status: 201, json: { id: existing.id } }
    const subscription = { id: randomUUID(), personId: device.personId, device, createdAt: this.now }
    this.subscriptions.push(subscription)
    return { status: 201, json: { id: subscription.id } }
  }

  private unsubscribe(me: Person, id: string): Reply {
    const index = this.subscriptions.findIndex((subscription) => subscription.id === id && subscription.personId === me.id)
    if (index >= 0) this.subscriptions.splice(index, 1)
    return { status: 204 }
  }

  private setPushSetting(me: Person, world: PushWorld, body: Record<string, unknown>): Reply {
    if (!WORLDS.includes(world) || typeof body.enabled !== 'boolean') return problem(422, 'reglage_invalide', 'Ce réglage n’existe pas.')
    me.pushSettings.set(world, body.enabled)
    return { status: 200, json: { world, enabled: body.enabled } satisfies Schemas['ReglagePush'] }
  }

  /** Cinq essais par heure et par personne ; l'essai part vers l'appareil de l'abonnement, sans passer par la plage de silence. */
  private sendTest(me: Person, subscriptionId: string): Reply {
    const subscription = this.subscriptions.find((candidate) => candidate.id === subscriptionId && candidate.personId === me.id)
    if (!subscription) return problem(404, 'introuvable', 'Cet appareil n’est plus abonné.')
    const hourAgo = Date.now() - 3_600_000
    me.testsSentAt = me.testsSentAt.filter((sentAt) => sentAt > hourAgo)
    if (me.testsSentAt.length >= TESTS_PER_HOUR) return problem(429, 'quota_notifications_essai', 'Cinq essais par heure.')
    me.testsSentAt.push(Date.now())
    this.inboxes.set(subscription.device, [...this.inbox(subscription.device), TEST_NOTIFICATION])
    return { status: 202, json: { state: 'queued' } satisfies Schemas['EssaiEnFile'] }
  }

  private deliveries(subscriptionId: string) {
    const subscription = this.subscriptions.find((candidate) => candidate.id === subscriptionId)
    return subscription ? this.inbox(subscription.device).map(() => ({ sent_at: this.now, subject: 'test' })) : []
  }

  /** La seule session de ce navigateur : le ticket d'un signalement y lit le nom de l'appareil. */
  private sessionsOf({ browser, os }: Device): Schemas['Page_Appareil_'] {
    const session = { id: randomUUID(), browser, os, current: true, created_at: this.now, last_seen_at: this.now, opened_with: 'code' } as const
    return { items: [session], next_cursor: null }
  }

  private helpCard(me: Person): Schemas['CarteDeLAide'] {
    const mine = this.reportsOf(me.id)
    return { open_reports: mine.filter(isOpen).length, fixed_unseen: mine.filter(({ fixedUnseen }) => fixedUnseen).length }
  }

  private newReport(personId: string, sent: Schemas['SignalementDemande'], { browser, os }: Pick<Device, 'browser' | 'os'>): Report {
    const { id, text, screen, app_version, error_refs = [] } = sent
    const { now } = this
    const detail: Schemas['Signalement'] = { id, text, screen, app_version, error_refs, device_browser: browser, device_os: os, state: 'received', created_at: now, state_at: now, messages: [], has_image: false }
    return { personId, detail, fixedUnseen: false, imageType: null }
  }

  /** Dix par jour de Paris, cinq en cours au plus ; l'appareil vient de la session, jamais du corps. */
  private fileReport(me: Person, device: Device, body: Record<string, unknown>): Reply {
    const mine = this.reportsOf(me.id)
    if (mine.filter(({ detail }) => detail.created_at.startsWith(this.day)).length >= REPORTS_PER_DAY) {
      return problem(429, 'quota_signalements', 'Dix signalements par jour.')
    }
    if (mine.filter(isOpen).length >= OPEN_REPORTS) return problem(409, 'trop_de_signalements_ouverts', 'Cinq signalements en cours au plus.')
    const report = this.newReport(me.id, body as Schemas['SignalementDemande'], device)
    this.reports.unshift(report)
    return { status: 201, json: { outcome: 'done', report: line(report), patch: { cards: { help: this.helpCard(me) } } } satisfies Schemas['SignalementEnvoye'] }
  }

  /** Ouvrir l'aide dit vus les signalements réparés : le point vert s'éteint. */
  private seeFixedReports(me: Person): Reply {
    for (const report of this.reportsOf(me.id)) report.fixedUnseen = false
    return { status: 200, json: { patch: { cards: { help: this.helpCard(me) } } } satisfies Schemas['SignalementsVus'] }
  }

  /** Celui d'une autre personne, même du foyer, est introuvable comme un inconnu. */
  private ownReport(me: Person, id: string) {
    return this.reports.find((report) => report.detail.id === id && report.personId === me.id)
  }

  private reportOf(me: Person, id: string): Reply {
    const report = this.ownReport(me, id)
    return report ? { status: 200, json: report.detail } : REPORT_NOT_FOUND
  }

  /** Un mot sur un signalement reçu ou vu, vingt au plus. */
  private addWord(me: Person, id: string, body: Record<string, unknown>): Reply {
    const report = this.ownReport(me, id)
    if (!report) return REPORT_NOT_FOUND
    if (!isOpen(report)) return problem(409, 'signalement_clos', 'Ce signalement est réparé ou fermé.')
    if (report.detail.messages.length >= WORDS_PER_REPORT) return problem(409, 'trop_de_mots', 'Vingt mots au plus.')
    const { id: wordId, text } = body as Schemas['MotDemande']
    const word: Schemas['MotDuSignalement'] = { id: wordId, author: 'person', body: text, created_at: this.now }
    report.detail.messages.push(word)
    return { status: 201, json: { outcome: 'done', message: word } satisfies Schemas['MotAjoute'] }
  }

  /** L'image vient en corps brut ; le monde n'en garde que le type annoncé. */
  private attachImage(me: Person, id: string, request: Request): Reply {
    const report = this.ownReport(me, id)
    if (!report) return REPORT_NOT_FOUND
    report.imageType = request.headers()['content-type'] ?? null
    report.detail.has_image = true
    return { status: 201, json: { outcome: 'done' } }
  }

  // Le fil est daté de l'heure du navigateur, non de celle du monde : le front ne reprend que le fil qui a servi le jour même.
  private threadsOf(me: Person): Schemas['ThreadSummary'][] {
    return this.threads
      .filter(({ ownerId }) => ownerId === me.id)
      .map(({ thread }) => ({ id: thread.id, expires_at: new Date(Date.now() + 86_400_000).toISOString(), has_pending_block: thread.pending_block !== null, last_activity_at: new Date().toISOString() }))
  }

  private openThread(me: Person): Reply {
    const thread: Thread = { id: randomUUID(), messages: [], pending_block: null, last_block: null, last_turn: null }
    this.threads.unshift({ ownerId: me.id, thread })
    return { status: 201, json: { id: thread.id } }
  }

  /** Le fil de quelqu'un d'autre n'existe pas pour la personne. */
  private threadReply(me: Person, id: string, reply: (thread: Thread) => Reply): Reply {
    const found = this.threads.find(({ ownerId, thread }) => ownerId === me.id && thread.id === id)
    return found ? reply(found.thread) : problem(404, 'fil_introuvable', 'Ce fil n’existe pas.')
  }

  /** Un tour, rendu d'un bloc en JSON (le front lit aussi bien un flux) ; un réglage proposé attend « Valider ». */
  private playTurn(me: Person, thread: Thread, body: Record<string, unknown>): Reply {
    const text = String(body.text)
    const answer = FIXED_ANSWERS[text] ?? ANY_OTHER_ANSWER
    const block = answer.goals ? this.goalsBlock(me, answer.goals) : null
    const at = new Date().toISOString()
    thread.messages.push({ role: 'person', at, segments: [{ t: 'txt', v: text }], block_ref: null, action: null, turn_id: null })
    thread.messages.push({ role: 'assistant', at, segments: answer.segments, block_ref: block && { id: block.id, version: block.version }, action: answer.action ?? null, turn_id: String(body.turn_id) })
    if (block) Object.assign(thread, { pending_block: block, last_block: block })
    thread.last_turn = { state: 'finished', issue: null }
    const reply: Schemas['TurnReply'] = {
      turn_id: String(body.turn_id),
      segments: answer.segments,
      action: answer.action ?? null,
      mode: 'normal',
      back_at: null,
      reduced_reason: null,
      remaining_today: null,
      served_by: null,
    }
    return { status: 200, json: reply }
  }

  /** Le réglage des objectifs, comme le récapitule popote-api #996 : de l'objectif actuel au nouveau, à partir de demain. */
  private goalsBlock(me: Person, goals: NonNullable<FixedAnswer['goals']>): Schemas['SettingBlock'] {
    const effectiveFrom = me.current === null ? this.day : nextDay(this.day)
    const energy = new Intl.NumberFormat('fr-FR').format(goals.energy_kcal)
    return {
      id: randomUUID(),
      version: 1,
      kind: 'reglage',
      day: this.day,
      expires_at: `${nextDay(this.day)}T05:00:00Z`,
      state: 'pending',
      can_validate: true,
      recompose_reason: null,
      content: {
        action: { kind: 'set_goals', ...goals, effective_from: effectiveFrom },
        de: me.current && { energy_kcal: me.current.energy_kcal, protein_g: me.current.protein_g },
        a: goals,
        effet: { first_time: me.current === null },
        summary: [
          { t: 'gras', v: `Énergie : ${energy} kcal` },
          { t: 'txt', v: me.current === null ? ', dès aujourd’hui.' : ', à partir de demain.' },
        ],
        can_validate: true,
      },
    }
  }

  /** « Valider », à la version vue : le réglage s'applique alors, et alors seulement ; la même validation rejouée ne change rien de plus. */
  private validateBlock(me: Person, thread: Thread, id: string, body: Record<string, unknown>): Reply {
    const block = thread.last_block
    if (block?.id !== id) return problem(404, 'bloc_introuvable', 'Ce bloc n’existe pas.')
    if (body.action !== 'valider' || body.version !== block.version) return problem(409, 'bloc_version_perimee', 'Le bloc a changé.', { block })
    // Le monde ne compose que des réglages d'objectifs.
    if (block.state === 'pending' && block.kind === 'reglage' && block.content.action.kind === 'set_goals') {
      const { energy_kcal, protein_g, effective_from } = block.content.action
      const goal = { energy_kcal, protein_g, effective_from }
      if (me.current === null) me.current = goal
      else me.pending = goal
      Object.assign(thread, { pending_block: null, last_block: { ...block, state: 'validated' } })
    }
    return { status: 200, json: { block: thread.last_block, meal_entry: null, advance: null } }
  }

  private get now() {
    return `${this.day}T10:00:00Z`
  }

  private rename(request: Request, body: Record<string, unknown>): Reply {
    const { nameVersion } = this.household
    if (request.headers()['if-match'] !== `"v${nameVersion}"`) {
      return problem(412, 'precondition_echouee', 'Le nom vient de changer.', { current: { custom_name: this.household.customName, name_version: nameVersion } })
    }
    this.household = { ...this.household, customName: typeof body.custom_name === 'string' ? body.custom_name : null, nameVersion: nameVersion + 1 }
    const renamed: Omit<Schemas['HouseholdRenamed'], 'patch'> = { custom_name: this.household.customName, name_version: this.household.nameVersion }
    return { status: 200, json: { ...renamed, patch: { cards: {}, server_now: this.now } } }
  }

  /** Une place prise par l'autre membre est refusée, avec les couleurs du moment : l'écran se met à jour. */
  private setColor(memberId: string, body: Record<string, unknown>): Reply {
    const member = this.person(memberId)
    const slot = Number(body.color_slot)
    const colors = () => this.members().map((person) => ({ member_id: person.id, color_slot: person.colorSlot }))
    const changed = member.colorSlot !== slot && body.expected_color_slot != null && member.colorSlot !== Number(body.expected_color_slot)
    if (changed) return problem(409, 'couleur_changee', 'Cette couleur vient de changer.', { colors: colors() })
    const holder = this.members().find((person) => person !== member && person.colorSlot === slot)
    if (holder) return problem(409, 'couleur_prise', `${holder.firstName} a déjà cette couleur.`, { colors: colors() })
    member.colorSlot = slot
    return { status: 200, json: { colors: colors(), patch: { cards: {}, server_now: this.now } } satisfies Schemas['ColorsSet'] }
  }

  /** La cuisine est celle du foyer : une écriture sur une version périmée est refusée avec la cuisine à jour. */
  private setAppliance(request: Request, code: string, body: Record<string, unknown>): Reply {
    const { version, appliances } = this.kitchen
    if (request.headers()['if-match'] !== `"v${version}"`) return problem(412, 'precondition_echouee', 'La cuisine vient de changer.', { current: this.kitchen })
    const target = appliances.find((candidate) => candidate.code === code)
    if (!target || typeof body.owned !== 'boolean') return problem(422, 'appareil_inconnu', 'Cet appareil n’existe pas.')
    const capacity = body.owned ? (typeof body.capacity === 'number' ? body.capacity : (target.capacity ?? target.default_capacity)) : null
    this.kitchen = {
      ...this.kitchen,
      version: version + 1,
      appliances: appliances.map((candidate) => (candidate === target ? { ...candidate, owned: body.owned as boolean, capacity } : candidate)),
    }
    return { status: 200, json: { ...this.kitchen, patch: { cards: {}, server_now: this.now } } }
  }

  /** Le complément est choisi pour tout le foyer, parmi ses produits. */
  private setSupplement(request: Request, body: Record<string, unknown>): Reply {
    const { version } = this.kitchen
    if (request.headers()['if-match'] !== `"v${version}"`) return problem(412, 'precondition_echouee', 'La cuisine vient de changer.', { current: this.kitchen })
    const chosen = this.foods.find(({ id }) => id === body.food_id)
    const supplement = chosen ? { food_id: chosen.id, name: chosen.name, protein_100g: chosen.per_100g.protein_g } : null
    this.kitchen = { ...this.kitchen, version: version + 1, supplement }
    return { status: 200, json: { ...this.kitchen, patch: { cards: {}, server_now: this.now } } }
  }

  /** Le complément du foyer ne se retire pas : il faut d'abord en choisir un autre. */
  private removeFood(request: Request, id: string): Reply {
    const removed = this.foods.find((candidate) => candidate.id === id)!
    if (request.headers()['if-match'] !== `"v${removed.version}"`) return problem(412, 'precondition_echouee', 'Ce produit vient de changer.', { current: removed })
    if (this.kitchen.supplement?.food_id === id) return problem(409, 'produit_complement', 'C’est le complément du foyer.')
    this.foods = this.foods.filter((candidate) => candidate !== removed)
    return { status: 204 }
  }

  private rememberedSummary() {
    const count = this.remembered.length
    return { total: count, genres: count === 0 ? [] : [{ genre: 'unit_weight', scope: 'household', count, can_forget_all: true }] }
  }

  /** Un oubli retire une chose, ou tout son genre ; l'identifiant de l'oubli est celui que donne le front, son annulation le rend. */
  private forget(body: Record<string, unknown>): Reply {
    if (typeof body.id !== 'string' || body.genre !== 'unit_weight') return problem(422, 'oubli_invalide', 'Rien à oublier.')
    const forgotten = this.remembered.filter(({ id }) => body.item_id === null || id === body.item_id)
    if (forgotten.length === 0) return problem(404, 'introuvable', 'C’était déjà oublié.')
    this.remembered = this.remembered.filter((item) => !forgotten.includes(item))
    this.forgettings.set(body.id, forgotten)
    return { status: 201, json: { id: body.id, count: forgotten.length, undo_until: `${this.day}T10:00:10Z` } }
  }

  private undoForgetting(forgettingId: string): Reply {
    const forgotten = this.forgettings.get(forgettingId)
    if (!forgotten) return problem(404, 'oubli_introuvable', 'Trop tard pour annuler.')
    this.forgettings.delete(forgettingId)
    this.remembered.push(...forgotten)
    return { status: 204 }
  }

  /** Ce que la personne lit : ses faits et ceux du foyer, jamais ceux de l'autre. */
  private factsOf(me: Person) {
    return this.facts.filter(({ ownerId }) => ownerId === null || ownerId === me.id)
  }

  /** Le fait d'un autre est introuvable, comme un inconnu. */
  private forgetFact(me: Person, id: string): Reply {
    const forgotten = this.factsOf(me).find(({ fact }) => fact.id === id)
    if (!forgotten) return problem(404, 'fait_introuvable', 'Ce fait n’existe pas.')
    this.facts = this.facts.filter((known) => known !== forgotten)
    return { status: 204 }
  }

  private forgetHabit(me: Person, request: Request, id: string): Reply {
    const forgotten = this.habits.find(({ ownerId, habit }) => ownerId === me.id && habit.id === id)
    if (!forgotten) return problem(404, 'habitude_introuvable', 'Cette habitude n’existe pas.')
    if (request.headers()['if-match'] !== `"v${forgotten.habit.version}"`) return problem(412, 'precondition_echouee', 'Cette habitude vient de changer.')
    this.habits = this.habits.filter((known) => known !== forgotten)
    return { status: 204 }
  }

  /** « Popote parle » est un réglage de la personne : celui de l'autre ne bouge pas. */
  private setSpeakReplies(me: Person, body: Record<string, unknown>): Reply {
    if (typeof body.enabled !== 'boolean') return problem(422, 'reglage_invalide', 'Ce réglage n’existe pas.')
    me.speaksReplies = body.enabled
    return { status: 200, json: { key: 'speak_replies', enabled: body.enabled, patch: { cards: {}, server_now: this.now } } satisfies Schemas['PreferenceSet'] }
  }

  /** Sans clé d'accès, la preuve passe par le code reçu par mail. */
  private prove(me: Person, body: Record<string, unknown>): Reply {
    if (body.method !== 'email_code' || body.code !== PROOF_CODE) return problem(422, 'code_invalide', 'Ce code ne va pas.')
    me.proved = true
    return { status: 204 }
  }

  /** Les données de la personne, lisibles après une preuve récente : un index, puis une section d'une page. */
  private exportOf(me: Person, path: string): Reply {
    if (!me.proved) return problem(403, 'reauthentification_requise', 'Prouve d’abord que c’est toi.')
    if (path === '/me/export') {
      const index: Schemas['IndexDExport'] = { exported_at: this.now, format_version: 1, sections: [{ name: 'profil', count: 1, href: '/api/v1/me/export/profil' }] }
      return { status: 200, json: index }
    }
    if (path === '/me/export/profil') {
      const page: Schemas['PageDExport'] = { section: 'profil', items: [{ first_name: me.firstName, email: me.email }], next_cursor: null }
      return { status: 200, json: page }
    }
    return problem(404, 'introuvable', 'Cette section n’existe pas.')
  }
}
