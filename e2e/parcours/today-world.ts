import { randomUUID } from 'node:crypto'
import type { BrowserContext, Route } from '@playwright/test'
import type { components } from '../../src/api/schema.d.ts'
import { AVAILABLE_LIMIT, QUIET_POPOTE } from '../aides/popote.ts'
import { corrected, DESSERT, dosage, FOODS, popoteAnswer, recapContent, turnStream, valuesOf, type RecapLine } from './today-popote.ts'

/*
 * Le monde des scénarios « Aujourd'hui » (spec § 13) : une seule API simulée, avec son état, que partagent les navigateurs de Sam et de Léa ;
 * ce que l'un écrit, l'autre le lit à sa requête suivante. Ce soir, des lasagnes sont prévues pour les deux ; le frigo en garde une part
 * pour chacun, et du chili, dont deux parts à sortir pour demain midi. Chaque écriture est rejouable : la même clé d'idempotence rend la même
 * réponse sans rien écrire de plus, comme l'API. Les réponses suivent `src/api/schema.d.ts`. Le monde garde chaque requête reçue
 * (`requests`), et `faults` y fait tomber le réseau ou le serveur. Popote y répond aux phrases des scénarios (`today-popote.ts`), et
 * la dictée comprend, phrase après phrase, ce que le test lui donne (`dictations`).
 */

type Schemas = components['schemas']
type Today = Schemas['Today']
// Le monde du parcours n'ouvre aucune session : ses choses à faire sont celles des parts, que la bulle du Frigo dit aussi.
type Chore = Exclude<NonNullable<Today['chore']>, { kind: 'to_store' | 'paused' }>

const TODAY = '2026-11-13'
const TOMORROW = '2026-11-14'
/** L'instant du monde, 20 h 30 à Paris : celui que rend le serveur, et l'horloge des pages. */
export const SERVER_NOW = `${TODAY}T19:30:00Z`
/** La limite du jour atteinte : Popote revient demain à 6 h, heure de Paris. */
const BACK_AT = `${TOMORROW}T05:00:00Z`
const PROBLEM = 'application/problem+json'
/** Le repas que dit chaque récapitulatif du monde. */
const DINNER: Schemas['MealTarget'] = { day: TODAY, meal: 'dinner', portion_id: null }
// Le fil relu de l'API ne garde que ses douze derniers messages.
const THREAD_WINDOW = 12
const BUDGET_TILE: Today['worlds']['budget'] = { state: 'remaining', remaining_cents: 115_000, month: '2026-11' }
const euros = (cents: number) => ({ amount_cents: cents, currency: 'EUR' as const })
/** Le Budget du foyer, tout rangé, que dit sa tuile : 1 150 € pour finir novembre. */
export const BUDGET: Schemas['EtatDuBudget'] = {
  today: TODAY,
  month: '2026-11',
  days_left: 18,
  currency: 'EUR',
  setup: { state: 'posed', started: true, step: null, theme: null, tracking_from: '2026-10-01', transfers_from: '2026-11-01' },
  partner: { joined: true, first_name: 'Léa' },
  my_share: { state: 'accepted', amount: euros(69_100) },
  pending_for_me: { proposal: null, advances_to_confirm: [] },
  bubble: { situation: 'all_sorted', amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null, proposal_id: null },
  to_finish: {
    mode: 'finish',
    state: 'ok',
    note: null,
    starts_on: null,
    amount: euros(115_000),
    per_day: euros(6_300),
    balance: euros(115_000),
    balance_kind: 'closingBooked',
    pending_debit: euros(0),
    reserved: { total: euros(0), items: [] },
    cushion: euros(0),
    shortfalls: [],
    partial: false,
    read_at: SERVER_NOW,
    read_state: 'fresh',
  },
  transfers: [],
  late_transfers: [],
  next_transfers: [],
  transfers_focus: 'current',
  calendar: { state: 'open', prepared_on: '2026-10-29', next_prepare_on: '2026-11-29' },
  month_paid: true,
  advances: [],
  double_payments: [],
  posts: [],
  fixed: { passed: 0, total: 0, items: [] },
  to_sort: { count: 0, pending_at_bank: 0, household: 0, personal_mine: 0 },
  set_aside: { total: euros(0), leftover_to_decide: euros(0), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
  leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposed_choice: null, proposed_always: null, proposer: null, effective_month: null, rule: 'ask' },
  personal: { any_connected: false, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: false } },
  review: { month: '2026-10', state: 'done', defaulted: false, reason: 'review', figures_read_at: null },
  bank: {
    state: 'connected',
    bank_name: 'Banque d’essai',
    granted_by: { first_name: 'Sam', is_me: true },
    valid_until: '2027-05-01T00:00:00Z',
    access_days_left: 169,
    can_take_over: false,
    unreachable_since: null,
    consents: [],
  },
  tile: BUDGET_TILE,
}

type Place = Schemas['NewProduct']['place']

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
  /** `meal` : le repas du moment ; `addition` : ce qui s'y ajoute (un dessert, des chips). */
  kind: 'meal' | 'addition'
  /** La part du frigo que la saisie a prise ; `null` pour ce qui ne vient pas du stock. */
  portionId: string | null
  energy: number
  protein: number
  estimated: boolean
  cancelled: boolean
}

/** Le fil du jour d'une personne, et le récapitulatif qu'il porte, avec ses lignes. */
interface Conversation {
  id: string
  messages: Schemas['ThreadMessage'][]
  block: Schemas['RecapBlock'] | null
  lines: RecapLine[]
}

interface SeenRequest {
  method: string
  path: string
  key: string | null
  body: unknown
}

/** Une réponse en JSON, ou un tour de Popote en flux. */
type Reply = { status: number; json: unknown } | { status: number; stream: string }

/**
 * Ce que subit une requête : `dropped` n'arrive pas au serveur, `unanswered` y est traitée mais sa réponse se perd, un nombre est l'erreur
 * que rend le serveur sans rien écrire.
 */
type Fault = 'dropped' | 'unanswered' | number

type DishName = 'lasagnes' | 'chili'
/** Une part de lasagnes, telle que l'API la compte dans les jauges. */
const LASAGNES_VALUES = { energy: 480, protein: 31 }
const CHILI_ID = randomUUID()
const LASAGNES_ID = randomUUID()

/** Les échanges d'avant ce soir, une minute chacun à partir de 18 h. */
const earlier = (count: number): Schemas['ThreadMessage'][] =>
  Array.from({ length: count }, (_, index) => {
    const at = `${TODAY}T17:${String(index).padStart(2, '0')}:00Z`
    return [
      { role: 'person' as const, at, segments: [{ t: 'txt' as const, v: `Question ${index + 1}` }], block_ref: null, action: null, turn_id: null },
      { role: 'assistant' as const, at, segments: [{ t: 'txt' as const, v: `Réponse ${index + 1}` }], block_ref: null, action: null, turn_id: null },
    ]
  }).flat()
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
  /** Une part de chili prévue hier midi, que Sam n'a pas mangée : « Et ta part ? », la chose qui vient en dernier. */
  askFate?: boolean
  /** Popote a atteint sa limite du jour. */
  resting?: boolean
  /** « Popote parle » : elle dit ses réponses à voix haute. */
  speaks?: boolean
  /** Sam a déjà parlé à Popote ce soir : son fil du jour a autant d'échanges, « Question 1 » et « Réponse 1 » d'abord. */
  earlierExchanges?: number
}

export class TodayWorld {
  readonly requests: SeenRequest[] = []
  /** Ce que subissent les écritures (`writes`) et la relecture de l'accueil (`reads`) ; `null` : elles passent. */
  readonly faults: { writes: Fault | null; reads: Fault | null } = { writes: null, reads: null }
  /** Ce que la dictée comprendra, phrase après phrase ; sans phrase, le son est illisible. */
  readonly dictations: string[] = []
  private readonly people: Person[]
  private readonly stock: Portion[]
  private readonly products: { place: Place; product: Schemas['Product'] }[] = []
  private seen: Schemas['PhotoRecapProduct'][] = []
  private readonly entries: Entry[] = []
  private readonly replies = new Map<string, Reply>()
  private readonly discardable: Portion[]
  private readonly toTakeOut: Portion[]
  private takenOut = false
  /** Les parts jetées, par « Jeté », le temps de l'annuler. */
  private readonly discards = new Map<string, Portion[]>()
  private readonly askEaten: Portion | null
  private readonly askFate: Portion | null
  /** Ce que Sam a répondu à « Et ta part ? ». */
  private fate: Schemas['PortionFateAnswer']['fate'] | null = null
  private readonly conversations = new Map<string, Conversation>()
  private readonly options: TodayOptions

  constructor(options: TodayOptions = {}) {
    this.options = options
    const planned = !options.nothingPlanned
    const [samPart, leaPart, ...lasagnes] = planned ? portions('lasagnes', 4) : []
    this.toTakeOut = planned ? portions('chili', 2) : []
    this.discardable = options.toDiscard ? portions('chili', 1) : []
    const chili = portions('chili', 12)
    this.askEaten = options.askEaten ? chili[0]! : null
    this.askFate = options.askFate ? chili[1]! : null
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
    if (options.earlierExchanges !== undefined) this.conversations.set(this.sam, { id: randomUUID(), messages: earlier(options.earlierExchanges), block: null, lines: [] })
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

  /** Popote verra `items` sur la prochaine photo. */
  sees(items: Schemas['PhotoRecapProduct'][]) {
    this.seen = items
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
      // Le son d'une dictée part en corps brut : seul un corps JSON se lit.
      const body = (await request.headerValue('Content-Type'))?.startsWith('application/json') ? (request.postDataJSON() as Record<string, unknown>) : null
      this.requests.push({ method: request.method(), path, key, body })
      const fault = request.method() === 'POST' ? this.faults.writes : path === '/me/today' ? this.faults.reads : null
      if (fault === 'dropped') return route.abort('internetdisconnected')
      if (typeof fault === 'number') return fulfill(route, problem(fault, 'panne'))
      const reply = this.answer(this.person(personId), request.method(), path, key, body ?? {})
      return fault === 'unanswered' ? route.abort('internetdisconnected') : fulfill(route, reply)
    })
  }

  private answer(me: Person, method: string, path: string, key: string | null, body: Record<string, unknown>): Reply {
    if (method === 'POST') {
      // La même clé rend la même réponse, sans rien écrire de plus.
      const known = key === null ? undefined : this.replies.get(key)
      if (known) return known
      const reply = this.write(me, path, body)
      if (key !== null && reply.status < 500) this.replies.set(key, reply)
      return reply
    }
    const [, threadId] = /^\/threads\/([^/]+)$/.exec(path) ?? []
    const [, habitId] = /^\/me\/habits\/([^/]+)\/dosage$/.exec(path) ?? []
    if (path === '/me') return { status: 200, json: this.describe(me) }
    if (path === '/me/today') return { status: 200, json: this.today(me) }
    if (path === '/me/fridge') return { status: 200, json: this.fridgeView(me) }
    // La tuile Budget précharge son écran quand le pointeur la survole.
    if (path === '/me/budget') return { status: 200, json: BUDGET }
    // Le lien des Réglages précharge le foyer dès que le clavier s'y attarde.
    if (path === '/household') return { status: 200, json: this.household(me) }
    if (path === '/cooking/state') return { status: 200, json: { bubble: { situation: 'nothing' }, ringing: [], sessions: [] } }
    if (path === '/recipes/recent') return { status: 200, json: { items: [] } }
    if (path === '/assistant/limite') return { status: 200, json: this.limit() }
    if (path === '/threads') return { status: 200, json: this.threads(me) }
    if (threadId !== undefined) return this.thread(me, threadId)
    if (path === '/me/habits') return { status: 200, json: { items: [DESSERT], next_cursor: null } }
    if (habitId === DESSERT.id) {
      const { journey } = this.mealPatch(me)
      return { status: 200, json: dosage(TODAY, journey.energy, journey.protein) }
    }
    if (path === '/foods') return { status: 200, json: { items: FOODS, next_cursor: null } }
    if (path === '/me/preferences' && this.options.speaks) return { status: 200, json: { person: { speak_replies: true }, device: { hands_free: false } } }
    const popote = QUIET_POPOTE[`/api/v1${path}`]
    if (popote !== undefined) return { status: 200, json: popote }
    return problem(404, 'introuvable', { detail: `GET ${path} n’existe pas dans ce monde.` })
  }

  private write(me: Person, path: string, body: Record<string, unknown>): Reply {
    const [, entryId] = /^\/me\/meal-entries\/([^/]+)\/cancellations$/.exec(path) ?? []
    const [, resolutionId] = /^\/me\/chore-resolutions\/([^/]+)\/cancellations$/.exec(path) ?? []
    const [, fatePortionId] = /^\/parts\/([^/]+)\/fates$/.exec(path) ?? []
    const [, threadId] = /^\/threads\/([^/]+)\/messages$/.exec(path) ?? []
    const [, blockThreadId, blockId, blockGesture] = /^\/threads\/([^/]+)\/blocks\/([^/]+)\/(validations|modifications)$/.exec(path) ?? []
    if (path === '/me/meal-entries') return this.note(me, body as Schemas['NewMealEntry'])
    if (entryId !== undefined) return this.cancel(me, entryId, body as Schemas['EntryCancellation'])
    if (path === '/me/chore-resolutions') return this.resolve(me, body as Schemas['ChoreResolution'])
    if (resolutionId !== undefined) return this.undoDiscard(me, resolutionId)
    if (fatePortionId !== undefined) return this.answerFate(fatePortionId, body as Schemas['PortionFateAnswer'])
    if (path === '/threads') return this.startThread(me)
    if (threadId !== undefined) return this.turn(me, threadId, body as Schemas['TurnRequest'])
    if (blockGesture === 'validations') return this.validate(me, blockThreadId!, blockId!, body as Schemas['BlockValidation'])
    if (blockGesture === 'modifications') return this.modify(me, blockThreadId!, blockId!, body as Schemas['BlockModification'])
    if (path === '/assistant/transcriptions') return this.transcribe()
    if (path === '/stock-photo-recaps') return { status: 200, json: { understood: this.seen.length > 0, items: this.seen, warnings: [] } satisfies Schemas['StockPhotoRecap'] }
    if (path === '/stock-batches') return this.store(body as Schemas['StockBatch'])
    return problem(404, 'introuvable', { detail: `POST ${path} n’existe pas dans ce monde.` })
  }

  /**
   * « Mangé » : la part prévue sort du frigo, une fois ; le dessert de l'habitude s'ajoute au repas noté. La même saisie renvoyée ne
   * note rien de plus.
   */
  private note(me: Person, entry: Schemas['NewMealEntry']): Reply {
    if (this.entries.some(({ id }) => id === entry.id)) return this.noted(me, entry.id, 'already_done', 200)
    if (entry.habit_id === DESSERT.id) return this.addDessert(me, entry)
    const [item] = entry.items
    if (me.planned === null || item?.type !== 'planned_dish' || item.portion_id !== me.planned) return problem(422, 'saisie_hors_monde')
    if (this.mealEntry(me) !== undefined) return problem(409, 'repas_deja_note', { today: this.mealPatch(me) })
    this.take(me.planned)
    this.entries.push({ id: entry.id, personId: me.id, version: 1, kind: 'meal', portionId: me.planned, ...LASAGNES_VALUES, estimated: false, cancelled: false })
    return this.noted(me, entry.id, 'done', 201)
  }

  private addDessert(me: Person, entry: Schemas['NewMealEntry']): Reply {
    if (this.mealEntry(me) === undefined) return problem(422, 'saisie_hors_monde', { detail: 'un dessert s’ajoute au repas noté' })
    const values = entry.items.map((item) => {
      if (item.type !== 'food') throw new Error(`le dessert porte un ${item.type}`)
      return valuesOf(item.food_id, item.quantity.amount)
    })
    const energy = values.reduce((total, { kcal }) => total + kcal, 0)
    const protein = Math.round(values.reduce((total, value) => total + value.protein, 0) * 10) / 10
    this.entries.push({ id: entry.id, personId: me.id, version: 1, kind: 'addition', portionId: null, energy, protein, estimated: false, cancelled: false })
    return this.noted(me, entry.id, 'done', 201)
  }

  private noted(me: Person, id: string, outcome: 'done' | 'already_done', status: number): Reply {
    return { status, json: this.entryNoted(me, id, outcome) }
  }

  private entryNoted(me: Person, id: string, outcome: 'done' | 'already_done'): Schemas['MealEntryNoted'] {
    const { version, kind } = this.entries.find((entry) => entry.id === id)!
    return {
      entry: { id, day: TODAY, meal: 'dinner', kind, version },
      lines: [],
      lost_meals: [],
      release_offer: null,
      replacement_offers: [],
      pantry: { outcome: 'none', lines: [] },
      patch: { ...this.mealPatch(me), outcome },
    }
  }

  /** « Annuler » : la saisie montrée, à la version lue ; sa part revient au frigo. Déjà annulée, la même réponse. */
  private cancel(me: Person, id: string, { entry_version: version }: Schemas['EntryCancellation']): Reply {
    const entry = this.entries.find((candidate) => candidate.id === id && candidate.personId === me.id)
    if (entry === undefined) return problem(404, 'saisie_introuvable')
    if (entry.version !== version) return problem(409, 'saisie_changee', { today: this.mealPatch(me) })
    if (!entry.cancelled) {
      entry.cancelled = true
      if (entry.portionId !== null) this.stock.push({ id: entry.portionId, dish: 'lasagnes' })
    }
    const json: Schemas['MealEntryCancelled'] = {
      entry: { id, day: TODAY, meal: 'dinner', kind: entry.kind, version, cancelled: true },
      restored_planned: entry.portionId !== null,
      lost_meals: [],
      patch: this.mealPatch(me),
    }
    return { status: 200, json }
  }

  /** « Jeté » ou « Je les sors » : les parts encore à régler le sont ; celles que l'autre a déjà réglées sont sautées. */
  private resolve(me: Person, { kind, portion_ids: ids, confirmed_not_eaten: notEaten }: Schemas['ChoreResolution']): Reply {
    let resolved = 0
    let resolutionId: string | null = null
    if (kind === 'take_out') {
      resolved = this.takenOut ? 0 : this.toTakeOut.filter(({ id }) => ids.includes(id)).length
      this.takenOut ||= resolved > 0
    } else {
      // Une part qui attend « Tu l'as mangée ? » n'est jetée qu'avec `confirmed_not_eaten`, comme le fait l'API.
      const unanswered = notEaten && this.askEaten !== null && this.stock.includes(this.askEaten) ? [this.askEaten] : []
      const thrown = [...this.toDiscard(), ...unanswered].filter(({ id }) => ids.includes(id))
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

  /** « Et ta part ? » : la part reste au frigo, va au congélateur ou à la poubelle ; la même réponse rejouée ne change plus rien. */
  private answerFate(portionId: string, { fate }: Schemas['PortionFateAnswer']): Reply {
    if (this.askFate?.id !== portionId) return problem(404, 'part_introuvable')
    const outcome = this.fate === null ? 'done' : 'already_done'
    if (this.fate === null) {
      this.fate = fate
      if (fate === 'trash') this.take(portionId)
    }
    const bubble: Schemas['AllSet'] = { kind: 'all_set', next: null, covered_until: null }
    const json: Schemas['PortionFateDone'] = {
      outcome,
      offer: null,
      week_patch: { today: TODAY, server_now: SERVER_NOW, valid_until: `${TODAY}T23:00:00Z`, people: [], days: [], bubble },
    }
    return { status: 200, json }
  }

  private undoDiscard(me: Person, resolutionId: string): Reply {
    const thrown = this.discards.get(resolutionId)
    if (thrown === undefined) return problem(404, 'reglement_introuvable')
    this.discards.delete(resolutionId)
    this.stock.push(...thrown)
    const json: Schemas['DiscardCancelled'] = { restored: thrown.length, patch: { ...this.chorePatch(me), outcome: 'done' } }
    return { status: 200, json }
  }

  private startThread(me: Person): Reply {
    const conversation: Conversation = { id: randomUUID(), messages: [], block: null, lines: [] }
    this.conversations.set(me.id, conversation)
    return { status: 201, json: { id: conversation.id } }
  }

  private threads(me: Person) {
    const conversation = this.conversations.get(me.id)
    const summary = (thread: Conversation): Schemas['ThreadSummary'] => ({
      id: thread.id,
      last_activity_at: SERVER_NOW,
      expires_at: `${TOMORROW}T03:00:00Z`,
      has_pending_block: thread.block?.state === 'pending',
    })
    return { items: conversation === undefined ? [] : [summary(conversation)], next_cursor: null }
  }

  private thread(me: Person, id: string): Reply {
    const conversation = this.conversations.get(me.id)
    if (conversation?.id !== id) return problem(404, 'fil_introuvable')
    const { messages, block } = conversation
    const json: Schemas['Thread'] = {
      id,
      messages: messages.slice(-THREAD_WINDOW),
      pending_block: block?.state === 'pending' ? block : null,
      last_block: block,
      last_turn: { state: 'finished', issue: null },
    }
    return { status: 200, json }
  }

  /** Un tour : la phrase de la personne, la réponse de Popote et son récapitulatif, qui remplace le précédent ; rien n'est noté. */
  private turn(me: Person, threadId: string, request: Schemas['TurnRequest']): Reply {
    const conversation = this.conversations.get(me.id)
    if (conversation?.id !== threadId) return problem(404, 'fil_introuvable')
    const said = popoteAnswer(request.text, { frozenChili: this.frozen().length, frozenProducts: this.productsAt('freezer').map(({ label }) => label), dinnerNoted: this.mealEntry(me) !== undefined })
    if (said === null) return problem(422, 'hors_scenario', { detail: `Popote n’a pas de réponse à « ${request.text} » dans ce monde.` })
    if (said.lines !== null) {
      conversation.lines = said.lines
      conversation.block = this.recap(said.lines, randomUUID(), 1, 'pending')
    }
    conversation.messages.push(
      { role: 'person', at: SERVER_NOW, segments: [{ t: 'txt', v: request.text }], block_ref: null, action: null, turn_id: null },
      { role: 'assistant', at: SERVER_NOW, segments: said.segments, block_ref: said.lines === null ? null : { id: conversation.block!.id, version: 1 }, action: said.action, turn_id: request.turn_id },
    )
    const reply: Schemas['TurnReply'] = {
      turn_id: request.turn_id,
      segments: said.segments,
      action: said.action,
      mode: 'normal',
      back_at: null,
      reduced_reason: null,
      remaining_today: null,
      served_by: null,
    }
    return { status: 200, stream: turnStream(reply) }
  }

  /** Le récapitulatif en attente, à la version lue, et seulement lui ; sinon le refus de l'API, avec le bloc à jour. */
  private pendingRecap(me: Person, threadId: string, blockId: string, version: number): Conversation | Reply {
    const conversation = this.conversations.get(me.id)
    const block = conversation?.id === threadId ? conversation.block : null
    if (block?.id !== blockId) return problem(404, 'bloc_introuvable')
    if (block.state !== 'pending') return problem(409, 'bloc_deja_traite', { block })
    if (block.version !== version) return problem(409, 'bloc_version_perimee', { block })
    return conversation!
  }

  /** « Tout valider » : une saisie pour ce qui n'est pas encore noté ; le plat prévu, s'il y est, sort du frigo. */
  private validate(me: Person, threadId: string, blockId: string, { version }: Schemas['BlockValidation']): Reply {
    const conversation = this.pendingRecap(me, threadId, blockId, version)
    if ('status' in conversation) return conversation
    const block = conversation.block!
    if (!block.can_validate) return problem(409, 'bloc_incomplet', { block })
    const toNote = conversation.lines.filter((line) => !line.already_noted)
    const dinner = toNote.some((line) => line.id === 'lasagnes')
    if (!dinner && this.mealEntry(me) === undefined) return problem(422, 'saisie_hors_monde', { detail: 'ce qui s’ajoute va avec le repas noté' })
    if (dinner) this.take(me.planned!)
    const { total } = recapContent(conversation.lines, DINNER)
    const id = randomUUID()
    this.entries.push({
      id,
      personId: me.id,
      version: 1,
      kind: dinner ? 'meal' : 'addition',
      portionId: dinner ? me.planned : null,
      energy: total.kcal,
      protein: total.protein_g,
      estimated: toNote.some((line) => line.mark === 'estime'),
      cancelled: false,
    })
    conversation.block = this.recap(conversation.lines, block.id, version + 1, 'validated')
    conversation.messages.push({ role: 'assistant', at: SERVER_NOW, segments: [{ t: 'gras', v: 'Tout est noté.' }], block_ref: null, action: null, turn_id: null })
    const json: Schemas['BlockValidated'] = { block: conversation.block, meal_entry: this.entryNoted(me, id, 'done'), advance: null }
    return { status: 200, json }
  }

  /** Une correction : le serveur recompose le récapitulatif, sans rien noter. */
  private modify(me: Person, threadId: string, blockId: string, { version, lines }: Schemas['BlockModification']): Reply {
    const conversation = this.pendingRecap(me, threadId, blockId, version)
    if ('status' in conversation) return conversation
    conversation.lines = corrected(conversation.lines, lines)
    conversation.block = this.recap(conversation.lines, blockId, version + 1, 'pending')
    return { status: 200, json: conversation.block }
  }

  private recap(lines: RecapLine[], id: string, version: number, state: 'pending' | 'validated'): Schemas['RecapBlock'] {
    const content = recapContent(lines, DINNER)
    return {
      id,
      kind: 'recapitulatif',
      version,
      state,
      can_validate: state === 'pending' && content.can_validate,
      content,
      day: TODAY,
      expires_at: `${TODAY}T22:59:59Z`,
      recompose_reason: null,
    }
  }

  private transcribe(): Reply {
    const text = this.dictations.shift()
    if (text === undefined) return problem(422, 'audio_illisible')
    const json: Schemas['Transcription'] = { text, usage: { audio_seconds: 2 } }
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
    return this.entries.findLast((entry) => entry.personId === person.id && entry.kind === 'meal' && !entry.cancelled)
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

  private household(me: Person): Schemas['Foyer'] {
    return {
      id: 'foyer-sam-lea',
      name: 'Foyer de Sam et Léa',
      custom_name: null,
      name_version: 1,
      seats: this.people.length,
      members: this.people.map((person) => ({
        id: person.id,
        first_name: person.firstName,
        color_slot: person.colorSlot,
        is_me: person === me,
        role: person === this.people[0] ? 'owner' : 'member',
      })),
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
      worlds: { ...worlds, budget: BUDGET_TILE, kitchen: this.kitchen() },
      popote: { available: !resting, back_at: resting ? BACK_AT : null },
    }
  }

  private mealPatch(me: Person): Schemas['MealPatch'] {
    const eaten = this.mealEntry(me)
    const counted = this.entries.filter((entry) => entry.personId === me.id && !entry.cancelled)
    const added = (values: (entry: Entry) => number) => counted.reduce((total, entry) => total + values(entry), 0)
    const gauge = (value: number, goal: number | undefined) => ({ value: Math.round(value * 10) / 10, goal: goal ?? null })
    return {
      meal_row: this.mealRow(me, eaten, counted.at(-1)),
      journey: {
        goals_set: me.goals !== null,
        energy: gauge(me.before.energy + added(({ energy }) => energy), me.goals?.energy),
        protein: gauge(me.before.protein + added(({ protein }) => protein), me.goals?.protein),
      },
      streak: eaten === undefined || me.streak.counts_today ? me.streak : { days: me.streak.days + 1, counts_today: true },
      chore: this.chore(me),
      worlds: { week: this.week(), fridge: this.fridge() },
      server_now: SERVER_NOW,
    }
  }

  /** `last` : la dernière saisie encore valable, celle qu'« Annuler » retire (le dessert avant le repas). */
  private mealRow(me: Person, eaten: Entry | undefined, last: Entry | undefined): Schemas['MealRow'] {
    if (me.planned === null) return { state: 'nothing_planned', dish: null, label: null, last_entry: null, other_ate_planned: null }
    const dish = { name: 'Lasagnes aux légumes', short_name: 'lasagnes', image_id: null, portion_id: me.planned }
    const other = this.other(me)
    return {
      state: eaten === undefined ? 'planned' : 'eaten',
      dish,
      label: null,
      last_entry: last === undefined ? null : { id: last.id, version: last.version, kind: last.kind, estimated: last.estimated, portions: last.portionId === null ? 0 : 1 },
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
    if (this.askEaten !== null && this.stock.includes(this.askEaten) && me === this.people[0]) {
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
    if (this.askFate !== null && this.fate === null && me === this.people[0]) {
      return {
        kind: 'ask_fate',
        dish_id: CHILI_ID,
        dish_short_name: 'chili',
        portion_ids: [this.askFate.id],
        portion_version: 1,
        meal: { day: '2026-11-12', meal: 'lunch' },
        person_id: me.id,
        noted: 'eaten_other',
        freeze: 'yes',
        freeze_refusal: null,
      }
    }
    return null
  }

  /** « Ranger » : ce monde ne range que des produits nouveaux, ceux d'une photo. */
  private store({ items }: Schemas['StockBatch']): Reply {
    const stored = items.filter((item) => item.type === 'product')
    if (stored.length !== items.length) return problem(422, 'hors_scenario', { detail: 'Ce monde ne range que des produits nouveaux.' })
    for (const { id, label, place, quantity = null, unit = null, best_before = null } of stored) {
      this.products.push({ place, product: { product_id: id, version: 1, label, quantity, unit, due_on: best_before, to_check: false } })
    }
    return { status: 201, json: { outcome: 'done', changes: [], shopping_offers: [], places: this.places(), door: this.fridge() } satisfies Schemas['StockBatchDone'] }
  }

  /** Les parts de chili encore au congélateur : ni décongelées, ni sorties pour demain. */
  private frozen() {
    return this.stock.filter((portion) => portion.dish === 'chili' && !this.discardable.includes(portion) && !(this.takenOut && this.toTakeOut.includes(portion)))
  }

  /** L'écran Frigo : sa porte, sa bulle et ses trois lieux. */
  private fridgeView(me: Person): Schemas['FridgeView'] {
    return { server_now: SERVER_NOW, door: this.fridge(), bubble: this.chore(me) ?? { kind: 'all_fresh' }, places: this.places() }
  }

  /** Les lasagnes et le chili décongelé au frigo, le reste du chili au congélateur ; les produits rangés, chacun à son lieu. */
  private places(): Schemas['Places'] {
    const shown = (id: string, shortName: string, portions: number, urgency: Schemas['FridgeDish']['urgency'], extra: Partial<Schemas['FridgeDish']> = {}) => ({
      dish_id: id,
      image_id: null,
      cooked_on: '2026-11-10',
      portions,
      short_name: shortName,
      take_out: null,
      to_discard: 0,
      urgency,
      ...extra,
    })
    const lasagnes = this.stock.filter(({ dish }) => dish === 'lasagnes').length
    const frozen = this.frozen().length
    const thawed = this.stock.filter(({ dish }) => dish === 'chili').length - frozen
    const discard = this.toDiscard().length
    const fridge = [
      ...(lasagnes > 0 ? [shown(LASAGNES_ID, 'lasagnes', lasagnes, { code: 'days_left', days: 2 })] : []),
      ...(thawed > 0 ? [shown(CHILI_ID, 'chili', thawed, discard > 0 ? { code: 'to_discard', since: '2026-11-05' } : { code: 'eat_today' }, { to_discard: discard })] : []),
    ]
    const takeOut = this.takenOut ? null : { count: this.toTakeOut.length, day: TOMORROW }
    return {
      fridge: { dishes: fridge, products: this.productsAt('fridge') },
      freezer: { dishes: frozen > 0 ? [shown(CHILI_ID, 'chili', frozen, { code: 'freezer_until', until: '2027-02-10' }, { take_out: takeOut })] : [], products: this.productsAt('freezer') },
      pantry: { products: this.productsAt('pantry') },
    }
  }

  /** Les produits rangés à `place`. */
  private productsAt(place: Place): Schemas['Product'][] {
    return this.products.filter((stored) => stored.place === place).map(({ product }) => product)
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

  private kitchen(): Schemas['Worlds']['kitchen'] {
    return { state: 'new_session', highlight: this.options.nothingPlanned === true, suggested_day: '2026-11-15' }
  }

  private limit() {
    if (!this.options.resting) return AVAILABLE_LIMIT
    return { ...AVAILABLE_LIMIT, available: false, mode: 'rest', cause: 'day', back_at: BACK_AT, day_back_at: BACK_AT, remaining_day_pct: 0 }
  }
}

function fulfill(route: Route, reply: Reply) {
  if ('stream' in reply) return route.fulfill({ status: reply.status, contentType: 'text/event-stream', body: reply.stream })
  return route.fulfill({ status: reply.status, contentType: reply.status >= 400 ? PROBLEM : 'application/json', body: JSON.stringify(reply.json) })
}
