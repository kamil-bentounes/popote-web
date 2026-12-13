import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request, Route } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { AVAILABLE_LIMIT, QUIET_POPOTE } from '../aides/popote.ts'

/*
 * Le monde des scénarios « Aujourd'hui » (spec § 13) : une seule API simulée, avec son état, que partagent les navigateurs de Sam et de Léa ;
 * ce que l'un écrit, l'autre le lit à sa requête suivante. Ce soir, des lasagnes sont prévues pour les deux ; le frigo en garde une part
 * pour chacun, et du chili, dont deux parts à sortir pour demain midi. Chaque écriture est rejouable : la même clé d'idempotence rend la même
 * réponse sans rien écrire de plus, comme l'API. Les réponses suivent `src/api/schema.d.ts`. Le monde garde chaque requête reçue
 * (`requests`), et `faults` y fait tomber le réseau ou le serveur.
 */

type Schemas = components['schemas']
type Today = Schemas['Today']
type Chore = NonNullable<Today['chore']>

const TODAY = '2026-11-13'
const TOMORROW = '2026-11-14'
/** L'instant du monde, 20 h 30 à Paris : celui que rend le serveur, et l'horloge des pages. */
export const SERVER_NOW = `${TODAY}T19:30:00Z`
/** La limite du jour atteinte : Popote revient demain à 6 h, heure de Paris. */
const BACK_AT = `${TOMORROW}T05:00:00Z`
const PROBLEM = 'application/problem+json'

interface Portion {
  id: string
  dish: DishName
}

interface Person {
  id: string
  firstName: string
  colorSlot: number
  goals: { energy: number; protein: number } | null
  /** Ce qui est noté avant ce soir (le midi), et la série telle qu'elle était avant le dîner. */
  before: { energy: number; protein: number }
  streak: Schemas['Streak']
  /** La part de lasagnes prévue pour son dîner ; `null` sans rien de prévu. */
  planned: string | null
}

interface Entry {
  id: string
  personId: string
  version: number
  portionId: string
  cancelled: boolean
}

interface SeenRequest {
  method: string
  path: string
  key: string | null
  body: unknown
}

interface Reply {
  status: number
  json: unknown
}

/**
 * Ce que subit une requête : `dropped` n'arrive pas au serveur, `unanswered` y est traitée mais sa réponse se perd, un nombre est l'erreur
 * que rend le serveur sans rien écrire.
 */
type Fault = 'dropped' | 'unanswered' | number

type DishName = 'lasagnes' | 'chili'
/** Une part de lasagnes, telle que l'API la compte dans les jauges. */
const LASAGNES = { name: 'Lasagnes aux légumes', energy: 480, protein: 31 }
const CHILI_ID = randomUUID()

const problem = (status: number, code: string, extra: object = {}): Reply => ({ status, json: { title: code, code, status, ...extra } })
const portions = (dish: DishName, count: number): Portion[] => Array.from({ length: count }, () => ({ id: randomUUID(), dish }))

export interface TodayOptions {
  /** Léa a ses objectifs ; sans eux, son accueil montre « Tes objectifs ? ». */
  leaGoals?: boolean
  /** Plus aucun repas prévu, ni ce soir ni ensuite. */
  nothingPlanned?: boolean
  /** Une part de chili décongelée depuis trop longtemps : à jeter. */
  toDiscard?: boolean
  /** Une part de chili prévue hier soir, que Sam n'a pas notée : la chose qui vient après les parts à jeter et à sortir. */
  askEaten?: boolean
  /** Popote a atteint sa limite du jour. */
  resting?: boolean
}

export class TodayWorld {
  readonly requests: SeenRequest[] = []
  /** Ce que subissent les écritures (`writes`) et la relecture de l'accueil (`reads`) ; `null` : elles passent. */
  readonly faults: { writes: Fault | null; reads: Fault | null } = { writes: null, reads: null }
  private readonly people: Person[]
  private readonly stock: Portion[]
  private readonly entries: Entry[] = []
  private readonly replies = new Map<string, Reply>()
  private readonly discardable: Portion[]
  private readonly toTakeOut: Portion[]
  private takenOut = false
  /** Les parts jetées, par « Jeté », le temps de l'annuler. */
  private readonly discards = new Map<string, Portion[]>()
  private readonly askEaten: Portion | null
  private readonly options: TodayOptions

  constructor(options: TodayOptions = {}) {
    this.options = options
    const planned = !options.nothingPlanned
    const [samPart, leaPart, ...lasagnes] = planned ? portions('lasagnes', 4) : []
    this.toTakeOut = planned ? portions('chili', 2) : []
    this.discardable = options.toDiscard ? portions('chili', 1) : []
    const chili = portions('chili', 12)
    this.askEaten = options.askEaten ? chili[0]! : null
    this.stock = [samPart, leaPart, ...lasagnes, ...this.toTakeOut, ...chili, ...this.discardable].filter((portion) => portion !== undefined)
    // Un soir sans rien de prévu, Sam n'a encore rien noté de la journée, et sa série est retombée.
    const samBefore = planned ? { energy: 1240, protein: 68 } : { energy: 0, protein: 0 }
    const samStreak = planned ? { days: 7, counts_today: true } : { days: 0, counts_today: false }
    this.people = [
      { id: randomUUID(), firstName: 'Sam', colorSlot: 1, goals: { energy: 2000, protein: 120 }, before: samBefore, streak: samStreak, planned: samPart?.id ?? null },
      {
        id: randomUUID(),
        firstName: 'Léa',
        colorSlot: 2,
        goals: options.leaGoals === false ? null : { energy: 1800, protein: 90 },
        before: { energy: 0, protein: 0 },
        streak: { days: 3, counts_today: false },
        planned: leaPart?.id ?? null,
      },
    ]
  }

  get sam() {
    return this.people[0]!.id
  }

  get lea() {
    return this.people[1]!.id
  }

  /** Les saisies que le serveur garde pour cette personne, annulées comprises. */
  entriesOf(personId: string): readonly Entry[] {
    return this.entries.filter((entry) => entry.personId === personId)
  }

  /** Les écritures reçues (le serveur les ait-il traitées ou non), dans l'ordre. */
  writes(): readonly SeenRequest[] {
    return this.requests.filter(({ method }) => method === 'POST')
  }

  async connect(context: BrowserContext, personId: string) {
    await context.route('**/api/**', async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname.replace('/api/v1', '')
      const key = (await request.headerValue('Idempotency-Key')) ?? null
      this.requests.push({ method: request.method(), path, key, body: request.postDataJSON() })
      const fault = request.method() === 'POST' ? this.faults.writes : path === '/me/today' ? this.faults.reads : null
      if (fault === 'dropped') return route.abort('internetdisconnected')
      if (typeof fault === 'number') return fulfill(route, problem(fault, 'panne'))
      const reply = this.answer(this.person(personId), request, path, key)
      return fault === 'unanswered' ? route.abort('internetdisconnected') : fulfill(route, reply)
    })
  }

  private answer(me: Person, request: Request, path: string, key: string | null): Reply {
    const route = `${request.method()} ${path}`
    const body = request.postDataJSON() as Record<string, unknown> | null
    const [, entryId] = /^\/me\/meal-entries\/([^/]+)\/cancellations$/.exec(path) ?? []
    const [, resolutionId] = /^\/me\/chore-resolutions\/([^/]+)\/cancellations$/.exec(path) ?? []

    if (route === 'GET /me') return { status: 200, json: this.describe(me) }
    if (route === 'GET /me/today') return { status: 200, json: this.today(me) }
    if (route === 'GET /cooking/state') return { status: 200, json: { bubble: { situation: 'nothing' }, ringing: [], sessions: [] } }
    if (route === 'GET /assistant/limite') return { status: 200, json: this.limit() }
    if (request.method() === 'POST') {
      // La même clé rend la même réponse, sans rien écrire de plus.
      const known = key === null ? undefined : this.replies.get(key)
      if (known) return known
      const reply = this.write(me, route, body ?? {}, entryId, resolutionId)
      if (key !== null && reply.status < 500) this.replies.set(key, reply)
      return reply
    }
    const popote = QUIET_POPOTE[`/api/v1${path}`]
    if (popote !== undefined) return { status: 200, json: popote }
    return problem(404, 'introuvable', { detail: `${route} n’existe pas dans ce monde.` })
  }

  private write(me: Person, route: string, body: Record<string, unknown>, entryId?: string, resolutionId?: string): Reply {
    if (route === 'POST /me/meal-entries') return this.note(me, body as Schemas['NewMealEntry'])
    if (route === `POST /me/meal-entries/${entryId}/cancellations`) return this.cancel(me, entryId!, body as Schemas['EntryCancellation'])
    if (route === 'POST /me/chore-resolutions') return this.resolve(me, body as Schemas['ChoreResolution'])
    if (route === `POST /me/chore-resolutions/${resolutionId}/cancellations`) return this.undoDiscard(me, resolutionId!)
    return problem(404, 'introuvable', { detail: `${route} n’existe pas dans ce monde.` })
  }

  /** « Mangé » : la part prévue sort du frigo, une fois ; la même saisie renvoyée ne note rien de plus. */
  private note(me: Person, entry: Schemas['NewMealEntry']): Reply {
    const [item] = entry.items
    if (me.planned === null || item?.type !== 'planned_dish' || item.portion_id !== me.planned) return problem(422, 'saisie_hors_monde')
    if (this.entries.some(({ id }) => id === entry.id)) return this.noted(me, entry.id, 'already_done', 200)
    if (this.mealEntry(me) !== undefined) return problem(409, 'repas_deja_note', { today: this.mealPatch(me) })
    this.take(me.planned)
    this.entries.push({ id: entry.id, personId: me.id, version: 1, portionId: me.planned, cancelled: false })
    return this.noted(me, entry.id, 'done', 201)
  }

  private noted(me: Person, id: string, outcome: 'done' | 'already_done', status: number): Reply {
    const { version } = this.entries.find((entry) => entry.id === id)!
    const json: Schemas['MealEntryNoted'] = {
      entry: { id, day: TODAY, meal: 'dinner', kind: 'meal', version },
      lines: [],
      lost_meals: [],
      release_offer: null,
      replacement_offers: [],
      pantry: { outcome: 'none', lines: [] },
      patch: { ...this.mealPatch(me), outcome },
    }
    return { status, json }
  }

  /** « Annuler » : la saisie montrée, à la version lue ; sa part revient au frigo. Déjà annulée, la même réponse. */
  private cancel(me: Person, id: string, { entry_version: version }: Schemas['EntryCancellation']): Reply {
    const entry = this.entries.find((candidate) => candidate.id === id && candidate.personId === me.id)
    if (entry === undefined) return problem(404, 'saisie_introuvable')
    if (entry.version !== version) return problem(409, 'saisie_changee', { today: this.mealPatch(me) })
    if (!entry.cancelled) {
      entry.cancelled = true
      this.stock.push({ id: entry.portionId, dish: 'lasagnes' })
    }
    const json: Schemas['MealEntryCancelled'] = {
      entry: { id, day: TODAY, meal: 'dinner', kind: 'meal', version, cancelled: true },
      restored_planned: true,
      patch: this.mealPatch(me),
    }
    return { status: 200, json }
  }

  /** « Jeté » ou « Je les sors » : les parts encore à régler le sont ; celles que l'autre a déjà réglées sont sautées. */
  private resolve(me: Person, { kind, portion_ids: ids }: Schemas['ChoreResolution']): Reply {
    let resolved = 0
    let resolutionId: string | null = null
    if (kind === 'take_out') {
      resolved = this.takenOut ? 0 : this.toTakeOut.filter(({ id }) => ids.includes(id)).length
      this.takenOut ||= resolved > 0
    } else {
      const thrown = this.toDiscard().filter(({ id }) => ids.includes(id))
      for (const { id } of thrown) this.take(id)
      resolved = thrown.length
      if (resolved > 0) {
        resolutionId = randomUUID()
        this.discards.set(resolutionId, thrown)
      }
    }
    const json: Schemas['ChoreResolved'] = {
      resolved,
      skipped: ids.length - resolved,
      resolution_id: resolutionId,
      undo_until: resolutionId === null ? null : `${TODAY}T19:30:30Z`,
      patch: { ...this.chorePatch(me), outcome: resolved === 0 ? 'already_done' : resolved < ids.length ? 'partly_done' : 'done' },
    }
    return { status: 201, json }
  }

  private undoDiscard(me: Person, resolutionId: string): Reply {
    const thrown = this.discards.get(resolutionId)
    if (thrown === undefined) return problem(404, 'reglement_introuvable')
    this.discards.delete(resolutionId)
    this.stock.push(...thrown)
    const json: Schemas['DiscardCancelled'] = { restored: thrown.length, patch: { ...this.chorePatch(me), outcome: 'done' } }
    return { status: 200, json }
  }

  private take(portionId: string) {
    const index = this.stock.findIndex(({ id }) => id === portionId)
    if (index < 0) throw new Error(`la part ${portionId} n’est plus au frigo`)
    this.stock.splice(index, 1)
  }

  /** Les parts à jeter encore au frigo. */
  private toDiscard() {
    return this.discardable.filter(({ id }) => this.stock.some((portion) => portion.id === id))
  }

  private person(id: string) {
    return this.people.find((person) => person.id === id)!
  }

  private other(me: Person) {
    return this.people.find((person) => person !== me)!
  }

  private mealEntry(person: Person) {
    return this.entries.findLast((entry) => entry.personId === person.id && !entry.cancelled)
  }

  private describe(me: Person): Schemas['Moi'] {
    return {
      id: me.id,
      email: `${me.firstName.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')}@exemple.fr`,
      display_name: me.firstName,
      household: { id: 'foyer-sam-lea', name: 'Foyer de Sam et Léa' },
      role: me === this.people[0] ? 'owner' : 'member',
      left_household_at: null,
      left_reason: null,
      other_member_first_name: this.other(me).firstName,
      scheduled_deletion_at: null,
    }
  }

  private today(me: Person): Today {
    const resting = this.options.resting === true
    const { meal_row, journey, streak, chore, worlds } = this.mealPatch(me)
    return {
      day: TODAY,
      meal: 'dinner',
      greeting: 'evening',
      valid_until: `${TODAY}T23:00:00Z`,
      person: { first_name: me.firstName, color_slot: me.colorSlot },
      meal_row,
      journey,
      streak,
      chore,
      worlds: { ...worlds, budget: { state: 'remaining', remaining_cents: 115_000, month: '2026-11' }, kitchen: this.kitchen() },
      popote: { available: !resting, back_at: resting ? BACK_AT : null },
    }
  }

  private mealPatch(me: Person): Schemas['MealPatch'] {
    const eaten = this.mealEntry(me)
    const portion = eaten === undefined ? null : LASAGNES
    const gauge = (before: number, added: number, goal: number | undefined) => ({ value: before + added, goal: goal ?? null })
    return {
      meal_row: this.mealRow(me, eaten),
      journey: {
        goals_set: me.goals !== null,
        energy: gauge(me.before.energy, portion?.energy ?? 0, me.goals?.energy),
        protein: gauge(me.before.protein, portion?.protein ?? 0, me.goals?.protein),
      },
      streak: eaten === undefined || me.streak.counts_today ? me.streak : { days: me.streak.days + 1, counts_today: true },
      chore: this.chore(me),
      worlds: { week: this.week(), fridge: this.fridge() },
      server_now: SERVER_NOW,
    }
  }

  private mealRow(me: Person, eaten: Entry | undefined): Schemas['MealRow'] {
    if (me.planned === null) return { state: 'nothing_planned', dish: null, label: null, last_entry: null, other_ate_planned: null }
    const dish = { name: LASAGNES.name, short_name: 'lasagnes', image_id: null, portion_id: me.planned }
    const other = this.other(me)
    return {
      state: eaten === undefined ? 'planned' : 'eaten',
      dish,
      label: null,
      last_entry: eaten === undefined ? null : { id: eaten.id, version: eaten.version, kind: 'meal', estimated: false },
      other_ate_planned: eaten === undefined && this.mealEntry(other) !== undefined ? { first_name: other.firstName } : null,
    }
  }

  private chorePatch(me: Person): Schemas['ChorePatch'] {
    return { chore: this.chore(me), worlds: { fridge: this.fridge() }, server_now: SERVER_NOW }
  }

  /** La chose à faire : une part à jeter d'abord, toujours (spec § 4.2), puis les parts à sortir, puis celle d'un autre monde. */
  private chore(me: Person): Chore | null {
    const discard = this.toDiscard()
    if (discard.length > 0) return {
        kind: 'discard',
        dish_id: CHILI_ID,
        dish_short_name: 'chili',
        portion_ids: discard.map(({ id }) => id),
        origin: 'taken_out',
        due_on: '2026-11-07',
        taken_out_on: '2026-11-05',
      }
    if (!this.takenOut && this.toTakeOut.length > 0) {
      return { kind: 'take_out', dish_id: CHILI_ID, dish_short_name: 'chili', portion_ids: this.toTakeOut.map(({ id }) => id), for: { day: TOMORROW, meal: 'lunch' } }
    }
    if (this.askEaten !== null && me === this.people[0]) {
      return {
        kind: 'ask_eaten',
        dish_id: CHILI_ID,
        dish_short_name: 'chili',
        portion_ids: [this.askEaten.id],
        meal: { day: '2026-11-12', meal: 'dinner' },
        person_id: me.id,
        slot_version: 1,
      }
    }
    return null
  }

  private fridge(): Schemas['Fridge'] {
    const discard = this.toDiscard().length
    const left = this.stock.length - discard
    const takeOut = this.takenOut ? 0 : this.toTakeOut.length
    const dishes = new Set(this.stock.map(({ dish }) => dish))
    return {
      state: discard > 0 ? 'to_discard' : takeOut > 0 ? 'to_take_out' : left > 0 ? 'ok' : 'empty',
      portions: left,
      dishes: dishes.size,
      to_take_out: takeOut,
      to_discard: discard,
      single_dish: dishes.size === 1 ? { short_name: [...dishes][0]!, portions: left } : null,
    }
  }

  private week(): Schemas['MealWorlds']['week'] {
    if (this.options.nothingPlanned) return { state: 'nothing_planned' }
    return {
      state: 'upcoming',
      next: [
        { day: TOMORROW, meal: 'lunch', kind: 'portion', short_name: 'chili' },
        { day: TOMORROW, meal: 'dinner', kind: 'portion', short_name: 'curry' },
      ],
    }
  }

  private kitchen(): Schemas['Kitchen'] {
    const suggest = this.options.nothingPlanned === true
    return { state: suggest ? 'suggest' : 'new_session', highlight: suggest, suggested_day: '2026-11-15' }
  }

  private limit() {
    if (!this.options.resting) return AVAILABLE_LIMIT
    return { ...AVAILABLE_LIMIT, available: false, mode: 'rest', cause: 'day', back_at: BACK_AT, day_back_at: BACK_AT, remaining_day_pct: 0 }
  }
}

function fulfill(route: Route, { status, json }: Reply) {
  return route.fulfill({ status, contentType: status >= 400 ? PROBLEM : 'application/json', body: JSON.stringify(json) })
}
