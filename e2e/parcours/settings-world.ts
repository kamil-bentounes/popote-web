import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'

/*
 * Le monde des scénarios « Foyer et réglages » (spec § 16) : une seule API simulée, avec son état, que partagent les navigateurs de Sam et
 * de Léa ; ce que l'un écrit, l'autre le lit à sa requête suivante. Le service de notifications est celui de ce monde : un essai arrive dans
 * la boîte de l'appareil (`inbox`). Les réponses suivent `src/api/schema.d.ts` ; `GET /me/settings` (popote-api #770), « Les derniers
 * envois » (#639) et ce que mange chacun, encore hors du contrat, suivent les formes que le front a recopiées de leurs branches. Le
 * monde garde chaque requête reçue (`requests`) : le critère 27 y cherche le poids.
 */

type Schemas = components['schemas']
type DatedGoal = Schemas['DatedGoal']
type PushWorld = Schemas['Monde']

/** Le jour du monde (Paris) et le lendemain, où vaut un objectif changé après le premier. */
export const TODAY = '2026-11-20'
const TOMORROW = '2026-11-21'
const BOUNDS: Schemas['GoalBounds'] = { energy_kcal: { min: 1200, max: 4000, step: 50 }, protein_g: { min: 40, max: 250, step: 5 } }
/** Une clé publique de serveur bien formée (65 octets, base64url) : le faux service de push n'en vérifie que la forme. */
export const PUSH_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url')
const TESTS_PER_HOUR = 5
const TEST_NOTIFICATION = 'Notification d’essai : Popote peut te prévenir sur cet appareil.'
const WORLDS: readonly PushWorld[] = ['fridge', 'week', 'budget', 'household']
const PROBLEM = 'application/problem+json'
const RETENTION: Schemas['DataRetention'] = {
  items: [{ thing: 'bank_operations', duration: { unit: 'months', value: 12 }, on_account_deletion: 'stays_with_household', in_backups_days: null }],
}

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
}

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
const perMeal = (energy: number, protein: number): Schemas['PerMeal'] => ({ energy_kcal: Math.round((energy * 0.35) / 10) * 10, protein_g: Math.round(protein * 0.35) })
const inBounds = ({ min, max, step }: Schemas['GoalBound'], value: number) => Number.isInteger(value) && value >= min && value <= max && (value - min) % step === 0

export class SettingsWorld {
  readonly requests: SeenRequest[] = []
  private readonly people: Person[] = []
  private readonly subscriptions: Subscription[] = []
  private readonly inboxes = new Map<Device, string[]>()
  private household = { id: randomUUID(), customName: null as string | null, nameVersion: 0 }

  /** Sam, propriétaire, et Léa, membre : le foyer de deux de la spec. `goals: false` les laisse sans objectifs. */
  constructor({ goals = true }: { goals?: boolean } = {}) {
    this.addPerson('Sam', 'sam@exemple.fr', 'owner', 1, goals ? { energy_kcal: 2400, protein_g: 160, effective_from: '2026-11-01' } : null)
    this.addPerson('Léa', 'lea@exemple.fr', 'member', 2, goals ? { energy_kcal: 2000, protein_g: 110, effective_from: '2026-11-01' } : null)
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

  /** Léa quitte le foyer : sa place se libère. */
  leave(personId: string) {
    this.person(personId).inHousehold = false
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
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>
    const route = `${request.method()} ${path}`
    const [, memberId] = /^\/household\/members\/([^/]+)\//.exec(path) ?? []
    const [, subscriptionId] = /^\/me\/push-subscriptions\/([^/]+)/.exec(path) ?? []
    const [, world] = /^\/me\/push-settings\/([^/]+)$/.exec(path) ?? []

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
    if (!me.inHousehold) return problem(403, 'aucun_foyer', 'Tu n’as plus de foyer.')
    if (route === 'GET /household') return { status: 200, json: this.describeHousehold(me) }
    if (route === 'GET /household/food-preferences') return { status: 200, json: { members: this.foodPreferences(me) } }
    if (route === 'PATCH /household') return this.rename(request, body)
    if (route === `GET /household/members/${memberId}/goals`) return this.memberGoals(memberId!)
    if (route === `PUT /household/members/${memberId}/color`) return this.setColor(memberId!, body)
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
      left_household_at: me.inHousehold ? null : `${TODAY}T09:00:00Z`,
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
      day: TODAY,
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
      effective_from_next: me.current === null ? TODAY : TOMORROW,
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
    const effectiveFrom = me.current === null ? TODAY : TOMORROW
    if (body.effective_from !== effectiveFrom) return problem(409, 'date_d_effet_changee', 'Le jour d’effet a changé.')
    const goal = { energy_kcal: energy, protein_g: protein, effective_from: effectiveFrom }
    if (me.current === null) me.current = goal
    else me.pending = goal
    return { status: 200, json: { outcome: 'done', effective_from: effectiveFrom, patch: { cards: { goals: this.goalsCard(me) }, server_now: `${TODAY}T10:00:00Z` } } }
  }

  private memberGoals(memberId: string): Reply {
    const member = this.person(memberId)
    const today: Schemas['MemberDay'] = {
      day: TODAY,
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
    return {
      cards: {
        goals,
        notifications: { state: notifications, devices_activated: mine.length },
        kitchen: me.inHousehold ? { state: 'set', appliances: ['four', 'plaques'], supplement: null } : null,
        household: me.inHousehold ? { state: this.members().length === 2 ? 'two' : 'alone' } : null,
        popote: null,
        help: { open_reports: 0, fixed_unseen: 0 },
      },
      dots: { to_set: [...(goals?.state === 'to_set' ? ['goals'] : []), ...(notifications === 'off' ? ['notifications'] : [])], green: [] },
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
    const subscription = { id: randomUUID(), personId: device.personId, device, createdAt: `${TODAY}T10:00:00Z` }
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
    return subscription ? this.inbox(subscription.device).map(() => ({ sent_at: `${TODAY}T10:00:00Z`, subject: 'test' })) : []
  }

  private rename(request: Request, body: Record<string, unknown>): Reply {
    const { nameVersion } = this.household
    if (request.headers()['if-match'] !== `"v${nameVersion}"`) {
      return problem(412, 'precondition_echouee', 'Le nom vient de changer.', { current: { custom_name: this.household.customName, name_version: nameVersion } })
    }
    this.household = { ...this.household, customName: typeof body.custom_name === 'string' ? body.custom_name : null, nameVersion: nameVersion + 1 }
    const renamed: Omit<Schemas['HouseholdRenamed'], 'patch'> = { custom_name: this.household.customName, name_version: this.household.nameVersion }
    return { status: 200, json: { ...renamed, patch: { cards: {}, server_now: `${TODAY}T10:00:00Z` } } }
  }

  /** Une place prise par l'autre membre est refusée, avec les couleurs du moment : l'écran se met à jour. */
  private setColor(memberId: string, body: Record<string, unknown>): Reply {
    const member = this.person(memberId)
    const slot = Number(body.color_slot)
    const colors = () => this.members().map((person) => ({ member_id: person.id, color_slot: person.colorSlot }))
    const holder = this.members().find((person) => person !== member && person.colorSlot === slot)
    if (holder) return problem(409, 'couleur_prise', `${holder.firstName} a déjà cette couleur.`, { colors: colors() })
    member.colorSlot = slot
    return { status: 200, json: { colors: colors(), patch: { cards: {}, server_now: `${TODAY}T10:00:00Z` } } satisfies Schemas['ColorsSet'] }
  }
}
