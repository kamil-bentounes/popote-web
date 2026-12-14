import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import { describe, euros, problem, serveApi, type Answer, type Person, type Reply, type Schemas, type SeenRequest } from './budget-api.ts'

/*
 * Le monde du mois (spec du monde Budget, § 19, scénarios 9 à 15) : le budget de Sam et Léa est posé, le compte joint branché par
 * Sam, et novembre est ouvert. L'API simulée calcule ce que l'écran lit (B1, les opérations, les virements) à partir de son état,
 * comme la vraie : l'écran n'en sait que ce qu'elle rend. Le monde garde chaque requête reçue (`writesTo`).
 */

type BudgetState = Answer<'/api/v1/me/budget', 'get'>
type Transfer = Schemas['Virement']
/** Un virement que l'API garde : il a son identifiant et sa version. */
type HeldTransfer = Transfer & { id: string; version: number }
type Operation = Schemas['Operation']
type Label = Schemas['Etiquette']

const BANK_NAME = 'Banque d’essai'
const MONTH = '2026-11'
const NEXT_MONTH = '2026-12'
/** Le jour où l'API prépare les virements du mois suivant (§ 7). */
const PREPARE_DAY = 29
/** La dernière lecture réussie de la banque, la veille au soir. */
const LAST_READ_AT = '2026-11-12T20:00:00Z'
/** Ce que le compte joint a pour finir novembre avant les dépenses des postes : chaque opération validée l'entame. */
const TO_FINISH_BEFORE_SPENDING = 102_000

interface Post {
  id: string
  label: string
  planned: number
  spent: number
}

/** Une opération du compte joint encore à ranger, avec l'étiquette que Popote a trouvée (`null` : elle ne devine pas). */
export interface SeedOperation {
  bankLabel: string
  cents: number
  post: string | null
  /** Ce qu'une correction lui fait retenir : le libellé reconnu, comme l'API le tire de celui de la banque. */
  pattern?: string
}

export interface MonthStart {
  /** Le jour de novembre où l'API se croit. */
  day: number
  toSort?: SeedOperation[]
  /** La banque ne répond plus depuis la lecture de la veille au soir. */
  bankDown?: boolean
}

export class MonthWorld {
  private readonly requests: SeenRequest[] = []
  private readonly people: [Person, Person]
  private today: string
  private readonly bankDown: boolean
  private readonly connectionId = randomUUID()
  private readonly posts: Post[]
  private readonly operations: Operation[]
  /** Ce qu'une correction de l'opération fait retenir, par identifiant. */
  private readonly patterns = new Map<string, string>()
  private readonly transfers: HeldTransfer[]
  /** Les virements que la prochaine lecture de la banque trouvera, avec leur jour. */
  private readonly arriving = new Map<string, string>()

  constructor({ day, toSort = [], bankDown = false }: MonthStart) {
    this.people = [
      { id: randomUUID(), firstName: 'Sam', email: 'sam@exemple.fr', seatId: randomUUID() },
      { id: randomUUID(), firstName: 'Léa', email: 'lea@exemple.fr', seatId: randomUUID() },
    ]
    this.today = `${MONTH}-${String(day).padStart(2, '0')}`
    this.bankDown = bankDown
    this.posts = [
      { id: randomUUID(), label: 'Courses', planned: 50_000, spent: 32_500 },
      { id: randomUUID(), label: 'Restaurants', planned: 20_000, spent: 11_800 },
      { id: randomUUID(), label: 'Sorties et culture', planned: 10_000, spent: 8_500 },
      { id: randomUUID(), label: 'Fast-food à emporter', planned: 8_000, spent: 5_300 },
    ]
    this.operations = toSort.map((seed) => this.operationOf(seed))
    // Les virements de novembre sont reçus le 2 ; dès le 29, ceux de décembre sont préparés, à verser.
    const shares = [69_100, 37_200]
    this.transfers = this.people.flatMap((person, index) => [
      this.transferOf(person, MONTH, shares[index]!, '2026-11-02'),
      ...(day >= PREPARE_DAY ? [this.transferOf(person, NEXT_MONTH, shares[index]!, null)] : []),
    ])
  }

  get sam() {
    return this.people[0].id
  }

  /** Les requêtes reçues qui écrivent (`POST`, `PUT`, `PATCH`, `DELETE`) sur ce chemin, ou sous lui. */
  writesTo(prefix: string): readonly SeenRequest[] {
    return this.requests.filter(({ method, path }) => method !== 'GET' && path.startsWith(prefix))
  }

  /** Le lendemain : l'API change de jour. */
  nextDay() {
    this.today = `${MONTH}-${String(Number(this.today.slice(-2)) + 1).padStart(2, '0')}`
  }

  /** Le virement de décembre de `firstName` arrive aujourd'hui sur le compte joint : la prochaine lecture de la banque le trouve. */
  transferArrives(firstName: string) {
    const transfer = this.transfers.find(({ person, month }) => person.first_name === firstName && month === NEXT_MONTH)
    if (transfer === undefined) throw new Error(`aucun virement de décembre pour ${firstName}`)
    this.arriving.set(transfer.id, this.today)
  }

  async connect(context: BrowserContext, personId: string) {
    await serveApi(context, this.requests, (request, path, body) => this.answer(this.person(personId), request, path, body))
  }

  private answer(me: Person, request: Request, path: string, body: Record<string, unknown>): Reply {
    const route = `${request.method()} ${path}`
    const query = new URL(request.url()).searchParams
    const [, transferId, action] = /^\/budget\/transfers\/([^/]+)\/(declarations|reminders)$/.exec(path) ?? []
    const [, operationId] = /^\/budget\/operations\/([^/]+)$/.exec(path) ?? []

    if (route === 'GET /me') return { status: 200, json: describe(me, this.people) }
    if (route === 'GET /me/budget') return { status: 200, json: this.budgetState(me) }
    if (route === 'GET /budget/advances') return { status: 200, json: { advances: [] } satisfies Answer<'/api/v1/budget/advances', 'get'> }
    if (route === 'GET /budget/bank-connections') return { status: 200, json: { items: [this.connection(me)] } }
    if (route === 'GET /budget/operations') {
      const items = this.operations.filter(
        (operation) => operation.status === query.get('status') && (query.get('month') === null || operation.counted_month === query.get('month')),
      )
      return { status: 200, json: { items, next_cursor: null } satisfies Answer<'/api/v1/budget/operations', 'get'> }
    }
    if (route === 'GET /budget/label-choices') return { status: 200, json: { choices: this.choices() } satisfies Answer<'/api/v1/budget/label-choices', 'get'> }
    if (operationId !== undefined && request.method() === 'PATCH') return this.relabel(me, operationId, request, body)
    if (route === 'POST /budget/operation-validations') return this.validate(me, body)
    if (route === 'POST /budget/bank-readings') return this.read(body)
    if (transferId !== undefined && action === 'declarations') return this.declare(me, transferId, body)
    if (transferId !== undefined && action === 'reminders') {
      const transfer = this.transfers.find(({ id }) => id === transferId)
      if (transfer === undefined) return problem(404, 'virement_introuvable')
      if (transfer.person.first_name === me.firstName) return problem(403, 'rappel_de_soi')
      return { status: 201, json: { reminded_on: this.today } satisfies Answer<'/api/v1/budget/transfers/{virement_id}/reminders', 'post', 201> }
    }
    return problem(404, 'introuvable')
  }

  /** « C'est fait », sur la version du virement que la personne a lue (`transfer_version`). */
  private declare(me: Person, id: string, body: Record<string, unknown>): Reply {
    const transfer = this.transfers.find((one) => one.id === id && one.person.first_name === me.firstName)
    if (transfer === undefined) return problem(404, 'virement_introuvable')
    if (typeof body.transfer_version !== 'number') return problem(422, 'requete_invalide')
    if (transfer.state === 'received') return problem(409, 'virement_recu')
    if (body.transfer_version !== transfer.version) return problem(409, 'virement_perime')
    transfer.state = 'announced'
    transfer.announced_at = `${this.today}T09:00:00Z`
    transfer.announced_source = 'declared'
    transfer.version += 1
    return {
      status: 201,
      json: { outcome: 'done', transfer: { ...transfer, person: { ...transfer.person, is_me: true } } } satisfies Answer<
        '/api/v1/budget/transfers/{virement_id}/declarations',
        'post',
        201
      >,
    }
  }

  /** Une lecture de la banque : ce qu'elle trouve se range, sauf quand la banque ne répond pas. */
  private read(body: Record<string, unknown>): Reply {
    if (body.connection_id !== this.connectionId) return problem(404, 'introuvable')
    const at = `${this.today}T09:00:00Z`
    if (!this.bankDown) {
      for (const [id, on] of this.arriving) {
        const transfer = this.transfers.find((one) => one.id === id)!
        Object.assign(transfer, { state: 'received', received: transfer.amount, received_on: on, version: transfer.version + 1 })
      }
      this.arriving.clear()
    }
    return {
      status: 201,
      json: {
        id: body.id as string,
        connection_id: this.connectionId,
        account_id: null,
        outcome: this.bankDown ? 'unreachable' : 'ok',
        new_operations: 0,
        pages: 1,
        pending: 0,
        started_at: at,
        finished_at: at,
        with_person: true,
      } satisfies Answer<'/api/v1/budget/bank-readings', 'post', 201>,
    }
  }

  /** Corriger une étiquette (`If-Match` sur la version) ; une correction retenue devient une règle, rendue avec l'opération. */
  private relabel(me: Person, id: string, request: Request, body: Record<string, unknown>): Reply {
    const operation = this.operations.find((one) => one.id === id)
    if (operation === undefined) return problem(404, 'introuvable')
    if (request.headers()['if-match'] !== `"v${operation.version}"`) return problem(412, 'version_perimee')
    const chosen = this.choices().find(({ kind, charge_id }) => {
      const asked = body.label as Pick<Label, 'kind' | 'charge_id'>
      return kind === asked.kind && charge_id === asked.charge_id
    })
    if (chosen === undefined) return problem(422, 'etiquette_inconnue')
    operation.label = chosen
    operation.estimated = false
    operation.version += 1
    const pattern = this.patterns.get(operation.id)
    // Seule une correction vers un poste devient une règle, ici.
    const retained_rule: Schemas['RegleRetenue'] | null =
      body.remember_rule === true && pattern !== undefined && chosen.kind === 'post'
        ? {
            id: randomUUID(),
            pattern,
            scope: 'household',
            source: 'correction',
            target: { ...chosen, kind: chosen.kind },
            created_at: `${this.today}T09:00:00Z`,
            created_by: { first_name: me.firstName, is_me: true },
          }
        : null
    return { status: 200, json: { operation, retained_rule } satisfies Answer<'/api/v1/budget/operations/{id}', 'patch'> }
  }

  /** « Tout valider » : chaque opération étiquetée, à sa version, se valide et monte son poste ; les autres restent. */
  private validate(me: Person, body: Record<string, unknown>): Reply {
    const asked = body.operations as { id: string; version: number }[]
    const results = asked.map(({ id, version }): Schemas['ResultatDUneLigne'] => {
      const operation = this.operations.find((one) => one.id === id)
      if (operation === undefined) return { id, result: 'not_found', version: null }
      if (operation.version !== version) return { id, result: 'stale_version', version: operation.version }
      if (operation.label === null) return { id, result: 'needs_label', version }
      Object.assign(operation, { status: 'validated', validated_at: `${this.today}T21:00:00Z`, validated_by: { first_name: me.firstName, is_me: true } })
      const post = this.posts.find(({ id: postId }) => postId === operation.label?.charge_id)
      if (post !== undefined) post.spent += operation.amount.amount_cents
      return { id, result: 'validated', version }
    })
    return { status: 200, json: { results } satisfies Answer<'/api/v1/budget/operation-validations', 'post'> }
  }

  /** Les étiquettes d'un débit du joint : les postes, « Pas une dépense à deux », « Autre ». */
  private choices(): Schemas['EtiquettePossible'][] {
    const none = { charge_id: null, charge_label: null, seat_id: null, seat_name: null }
    return [
      ...this.posts.map(({ id, label }) => ({ kind: 'post' as const, charge_id: id, charge_label: label, seat_id: null, seat_name: null })),
      { kind: 'not_shared', ...none },
      { kind: 'other', ...none },
    ]
  }

  private operationOf({ bankLabel, cents, post, pattern }: SeedOperation): Operation {
    const id = randomUUID()
    if (pattern !== undefined) this.patterns.set(id, pattern)
    const charge = post === null ? undefined : this.posts.find(({ label }) => label === post)
    if (post !== null && charge === undefined) throw new Error(`poste inconnu : ${post}`)
    return {
      id,
      version: 1,
      date: '2026-11-12',
      counted_month: MONTH,
      direction: 'debit',
      amount: euros(cents),
      bank_label: bankLabel,
      label: charge === undefined ? null : { kind: 'post', charge_id: charge.id, charge_label: charge.label, seat_id: null, seat_name: null },
      status: 'to_sort',
      estimated: false,
      question: null,
      validated_at: null,
      validated_by: null,
      scope: 'household',
      owner: null,
      transfer_answers: [],
    }
  }

  private transferOf(person: Person, month: string, cents: number, receivedOn: string | null): HeldTransfer {
    return {
      id: randomUUID(),
      version: 1,
      forecast: false,
      calendar: 'open',
      month,
      person: { first_name: person.firstName, is_me: false },
      seat_id: person.seatId,
      amount: euros(cents),
      state: receivedOn === null ? 'to_pay' : 'received',
      tied_credits: [],
      announced_at: null,
      announced_source: null,
      received: euros(receivedOn === null ? 0 : cents),
      received_on: receivedOn,
    }
  }

  private connection(me: Person): Schemas['ConnexionBancaire'] {
    const sam = me === this.people[0]
    return {
      id: this.connectionId,
      version: 2,
      account_use: 'joint',
      state: this.bankDown ? 'unreachable' : 'connected',
      read_state: this.bankDown ? 'failed' : 'ok',
      valid_until: '2027-05-12T20:00:00Z',
      can_manage: sam,
      owner: { first_name: 'Sam', is_me: sam },
      accounts: [{ id: randomUUID(), last4: '4821', kind: 'CACC', chosen: true }],
    }
  }

  private person(id: string) {
    const person = this.people.find((other) => other.id === id)
    if (person === undefined) throw new Error(`personne inconnue du monde du mois : ${id}`)
    return person
  }

  /** Ce que la bulle dit d'abord (§ 6) : le virement du mois montré, la banque qui ne répond pas, les opérations à ranger. */
  private bubble(mine: Transfer | undefined, partner: Transfer | undefined, toSort: number): BudgetState['bubble'] {
    const quiet = { amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null }
    if (mine?.state === 'to_pay') return { ...quiet, situation: 'transfer_due', amount: mine.amount, month: mine.month, since: 'prepared' }
    if (mine?.state === 'announced') return { ...quiet, situation: 'transfer_announced', month: mine.month }
    if (mine?.state === 'received' && partner !== undefined && partner.state !== 'received')
      return { ...quiet, situation: 'transfer_received_other_pending', amount: mine.amount, month: mine.month }
    if (this.bankDown) return { ...quiet, situation: 'bank_unreachable' }
    if (toSort > 0) return { ...quiet, situation: 'to_sort', count: toSort }
    return { ...quiet, situation: 'all_sorted' }
  }

  /** L'état du Budget (B1) vu par `me` : son virement d'abord, les postes, le bloc du haut et ce que la bulle dit. */
  private budgetState(me: Person): BudgetState {
    const other = me === this.people[0] ? this.people[1] : this.people[0]
    const prepared = Number(this.today.slice(-2)) >= PREPARE_DAY
    const focus = prepared ? NEXT_MONTH : MONTH
    const seen = (transfer: Transfer): Transfer => ({ ...transfer, person: { ...transfer.person, is_me: transfer.person.first_name === me.firstName } })
    const ofMonth = (month: string) =>
      this.transfers
        .filter((transfer) => transfer.month === month)
        .map(seen)
        .sort((first, second) => Number(second.person.is_me) - Number(first.person.is_me))
    const shown = ofMonth(focus)
    const toSort = this.operations.filter(({ status }) => status === 'to_sort').length
    const spent = this.posts.reduce((total, { spent: cents }) => total + cents, 0)
    const amount = TO_FINISH_BEFORE_SPENDING - spent
    return {
      today: this.today,
      month: MONTH,
      days_left: 30 - Number(this.today.slice(-2)),
      currency: 'EUR',
      setup: { state: 'posed', started: true, step: null, theme: null, tracking_from: '2026-10-01', transfers_from: '2026-11-01' },
      partner: { joined: true, first_name: other.firstName },
      my_share: { state: 'accepted', amount: shown.find(({ person }) => person.is_me)!.amount },
      pending_for_me: { proposal: null, advances_to_confirm: [] },
      bubble: this.bubble(
        shown.find(({ person }) => person.is_me),
        shown.find(({ person }) => !person.is_me),
        toSort,
      ),
      to_finish: {
        mode: 'finish',
        state: 'ok',
        note: null,
        starts_on: null,
        amount: euros(amount),
        per_day: euros(Math.floor(amount / Math.max(1, 30 - Number(this.today.slice(-2))))),
        balance: euros(amount + 8_000),
        balance_kind: 'closingBooked',
        pending_debit: euros(0),
        reserved: { total: euros(8_000), items: [{ charge_id: randomUUID(), label: 'Copropriété', due_month: '2027-01', amount: euros(8_000) }] },
        cushion: euros(0),
        shortfalls: [],
        partial: false,
        read_at: LAST_READ_AT,
        read_state: this.bankDown ? 'stale' : 'fresh',
      },
      transfers: ofMonth(MONTH),
      next_transfers: prepared ? ofMonth(NEXT_MONTH) : [],
      transfers_focus: prepared ? 'next' : 'current',
      calendar: {
        state: 'open',
        prepared_on: prepared ? `${MONTH}-${PREPARE_DAY}` : '2026-10-29',
        next_prepare_on: `${prepared ? NEXT_MONTH : MONTH}-${PREPARE_DAY}`,
      },
      month_paid: true,
      advances: [],
      double_payments: [],
      posts: this.posts.map(({ id, label, planned, spent: cents }) => ({
        charge_id: id,
        label,
        spent: euros(cents),
        planned: euros(planned),
        over_by: cents > planned ? euros(cents - planned) : null,
      })),
      fixed: { passed: 3, total: 3, items: [] },
      to_sort: { count: toSort, pending_at_bank: 0, household: toSort, personal_mine: 0 },
      set_aside: { total: euros(0), leftover_to_decide: euros(0), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
      leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposed_choice: null, proposed_always: null, proposer: null, effective_month: null, rule: 'ask' },
      personal: { any_connected: false, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: false } },
      review: { month: '2026-10', state: 'done', defaulted: false, reason: 'review', figures_read_at: null },
      bank: {
        state: this.bankDown ? 'unreachable' : 'connected',
        bank_name: BANK_NAME,
        granted_by: { first_name: 'Sam', is_me: me === this.people[0] },
        valid_until: '2027-05-12T20:00:00Z',
        access_days_left: 169,
        can_take_over: false,
        unreachable_since: this.bankDown ? LAST_READ_AT : null,
        consents: [],
      },
      tile: { state: 'remaining', remaining_cents: amount, month: MONTH },
    }
  }
}
