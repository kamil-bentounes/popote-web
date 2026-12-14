import { randomBytes, randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import type { components, paths } from '../../src/api/schema.d.ts'
import { QUIET_POPOTE } from '../aides/popote.ts'

/*
 * Le monde des scénarios du Budget (spec du monde Budget, § 19) : une seule API simulée, avec son état, et une banque d'essai aux
 * réponses fixées. Les réponses suivent `src/api/schema.d.ts`. Le monde garde chaque requête reçue : les critères y cherchent ce qui
 * part (`writesTo`), et ce qui ne part pas.
 */

type Schemas = components['schemas']
type Setup = Schemas['Setup']
type Charge = Schemas['Charge']
type Connection = Schemas['ConnexionBancaire']
type Method = 'get' | 'put' | 'post' | 'patch'
/** Le corps d'une réponse réussie, tel que le contrat le décrit. */
type Answer<Path extends keyof paths, Verb extends Method, Status extends 200 | 201 = 200> = paths[Path][Verb] extends {
  responses: { [code in Status]: { content: { 'application/json': infer Json } } }
}
  ? Json
  : never

interface SeenRequest {
  method: string
  path: string
  body: Record<string, unknown>
}

interface Reply {
  status: number
  json?: unknown
}

const PROBLEM = 'application/problem+json'
/** La banque d'essai : son adresse, celle où l'API envoie la personne donner son accord. */
const TEST_BANK = 'https://banque-essai.exemple'
const BANK_NAME = 'Banque d’essai'
const euros = (cents: number): Schemas['Montant'] => ({ amount_cents: cents, currency: 'EUR' })
const problem = (status: number, code: string, more: object = {}): Reply => ({ status, json: { title: code, status, code, ...more } })
const pastille = (code: string, label: string, period: Charge['period'] = 'month', credit_code: string | null = null): Schemas['PastilleDuCatalogue'] => ({
  code,
  label,
  period,
  nature: 'fixed',
  also_in: [],
  credit_code,
})

/** Les oublis fréquents (§ 5.3) : l'API n'y met jamais une charge déjà posée. */
const FORGOTTEN: readonly Schemas['Oubli'][] = [
  { code: 'property_tax', label: 'Taxe foncière', theme: 1, period: 'year', nature: 'fixed', annual_first: true },
  { code: 'car_insurance', label: 'Assurance auto', theme: 3, period: 'year', nature: 'fixed', annual_first: true },
  { code: 'gifts', label: 'Cadeaux', theme: 6, period: 'year', nature: 'post', annual_first: true },
]

/** Les sept thèmes, tels que les rend l'API (les libellés de `catalogue.py`) : de quoi jouer chaque critère, pas le catalogue entier. */
const CATALOG: Schemas['Catalogue'] = {
  themes: [
    {
      number: 1,
      label: 'Logement',
      pastilles: [
        pastille('rent', 'Loyer ou crédit', 'month', 'home_loan'),
        pastille('electricity', 'Électricité'),
        pastille('internet', 'Internet'),
        pastille('home_insurance', 'Assurance habitation'),
        pastille('condo', 'Copropriété', 'quarter'),
        pastille('property_tax', 'Taxe foncière', 'year'),
      ],
    },
    {
      number: 2,
      label: 'Crédits',
      pastilles: [pastille('home_loan', 'Crédit du logement'), pastille('car_loan', 'Crédit auto'), pastille('personal_loan', 'Prêt personnel')],
    },
    { number: 3, label: 'Voiture et transports', pastilles: [pastille('car_insurance', 'Assurance auto'), pastille('fuel', 'Carburant')] },
    { number: 4, label: 'Manger', pastilles: [pastille('groceries', 'Courses'), pastille('restaurants', 'Restaurants')] },
    { number: 5, label: 'Abonnements', pastilles: [pastille('mobile_plan', 'Forfait mobile'), pastille('streaming', 'Streaming')] },
    { number: 6, label: 'Santé et loisirs', pastilles: [pastille('health_insurance', 'Mutuelle'), pastille('outings', 'Sorties et culture')] },
    { number: 7, label: 'Enfants et animaux', pastilles: [pastille('childcare', 'Garde d’enfants'), pastille('pet_food', 'Croquettes')] },
  ],
  forgotten: [...FORGOTTEN],
}

/** Ce que dit la banque d'essai des comptes de Sam : l'API n'y propose pour le compte joint que des comptes courants (§ 11.1). */
const JOINT_ACCOUNTS = ['4821', '0937']
/** Ce que la première lecture trouve : 90 jours du compte joint. */
const FIRST_READING_OPERATIONS = 37

interface Person {
  id: string
  firstName: string
  email: string
  seatId: string
}

interface Authorization {
  id: string
  token: string
  ownerId: string
  used: boolean
}

const monthly = ({ amount, period }: Pick<Charge, 'amount' | 'period'>) => Math.round(amount.amount_cents / { month: 1, quarter: 3, year: 12 }[period])

/** Où en est le brouillon au départ d'un scénario : pas encore posé, ou repris à un thème, au partage, posé. */
export type Start =
  | { step: 'incomes' }
  | { step: 'charges'; theme: number; charges?: SeedCharge[] }
  | { step: 'share'; charges: SeedCharge[] }
  | { step: 'posed'; charges: SeedCharge[] }
/** Une charge déjà dite : à deux (`shared`), à Sam ou à Léa. */
export type SeedCharge = Pick<Charge, 'code' | 'label' | 'theme' | 'period'> & { cents: number; whose: 'shared' | 'sam' | 'lea' }

export class BudgetWorld {
  private readonly requests: SeenRequest[] = []
  private readonly people: [Person, Person]
  private plan: Omit<Setup, 'places' | 'forgotten' | 'totals'>
  private readonly incomes = new Map<string, number | null>()
  private readonly authorizations: Authorization[] = []
  /** Les accès à la banque, chacun avec la personne qui l'a donné. */
  private readonly connections: { ownerId: string; connection: Connection }[] = []

  /** Sam et Léa, tous deux dans le foyer ; Sam pose le budget. Leurs revenus sont dits dès qu'un scénario commence après eux. */
  constructor(start: Start = { step: 'incomes' }) {
    this.people = [
      { id: randomUUID(), firstName: 'Sam', email: 'sam@exemple.fr', seatId: randomUUID() },
      { id: randomUUID(), firstName: 'Léa', email: 'lea@exemple.fr', seatId: randomUUID() },
    ]
    const [sam, lea] = this.people
    const said = start.step !== 'incomes'
    this.incomes.set(sam.seatId, said ? 260_000 : null)
    this.incomes.set(lea.seatId, said ? 140_000 : null)
    this.plan = {
      state: start.step === 'posed' ? 'posed' : 'drafting',
      plan_version: 1,
      step: start.step === 'posed' ? 'share' : start.step,
      theme: start.step === 'charges' ? start.theme : null,
      share_rule: start.step === 'posed' ? 'income' : null,
      charges: ('charges' in start ? (start.charges ?? []) : []).map((seed) => this.chargeOf(seed)),
    }
  }

  get sam() {
    return this.people[0].id
  }

  /** L'état du brouillon, tel que l'API le garde. */
  get state() {
    return this.plan.state
  }

  /** Les comptes branchés, quel qu'en soit l'état. */
  bankConnections(): readonly Connection[] {
    return this.connections.map(({ connection }) => connection)
  }

  /** Les requêtes reçues qui écrivent (`POST`, `PUT`, `PATCH`, `DELETE`) sur ce chemin, ou sous lui. */
  writesTo(prefix: string): readonly SeenRequest[] {
    return this.requests.filter(({ method, path }) => method !== 'GET' && path.startsWith(prefix))
  }

  async connect(context: BrowserContext, personId: string) {
    await context.route('**/api/**', async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname.replace('/api/v1', '')
      const body = (request.headers()['content-type']?.startsWith('application/json') ? request.postDataJSON() : {}) as Record<string, unknown>
      this.requests.push({ method: request.method(), path, body })
      const { status, json } = this.answer(personId, request, path, body)
      await route.fulfill({ status, contentType: status >= 400 ? PROBLEM : 'application/json', body: json === undefined ? '' : JSON.stringify(json) })
    })
    // La banque d'essai : la page où Sam dit oui ou non, qui le renvoie à l'adresse de retour avec le jeton de sa demande.
    await context.route(`${TEST_BANK}/**`, async (route) => {
      const asked = new URL(route.request().url())
      const back = `${asked.searchParams.get('redirect_uri')}?state=${asked.searchParams.get('state')}`
      const answers = `<a href="${back}&amp;code=essai">J’accepte</a> <a href="${back}&amp;error=access_denied">Je refuse</a>`
      await route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html lang="fr"><title>${BANK_NAME}</title><h1>${BANK_NAME}</h1>${answers}</html>`,
      })
    })
    // Le WebKit de Playwright 1.65 s'arrête sur une assertion quand une page d'un autre site mène à une page en COOP `same-origin`
    // (microsoft/playwright#44254) : sous WebKit, la page du retour arrive de la banque sans cet en-tête, et le reste en garde.
    if (context.browser()?.browserType().name() === 'webkit') {
      await context.route(
        (url) => url.pathname === '/budget/banque/retour',
        async (route) => {
          const response = await route.fetch()
          const { 'cross-origin-opener-policy': _withoutOpenerPolicy, ...headers } = response.headers()
          await route.fulfill({ response, headers })
        },
      )
    }
  }

  private answer(personId: string, request: Request, path: string, body: Record<string, unknown>): Reply {
    const me = this.person(personId)
    const route = `${request.method()} ${path}`
    const [, seatId] = /^\/budget\/seats\/([^/]+)\/income$/.exec(path) ?? []
    const [, connectionId] = /^\/budget\/bank-connections\/([^/]+)\/accounts$/.exec(path) ?? []

    const quiet = QUIET_POPOTE[`/api/v1${path}`]
    if (request.method() === 'GET' && quiet !== undefined) return { status: 200, json: quiet }
    if (route === 'GET /me') return { status: 200, json: this.describe(me) }
    if (route === 'GET /me/budget') return { status: 200, json: this.budgetState(me) }
    if (route === 'GET /budget/setup') return { status: 200, json: this.setup(me) }
    if (route === 'GET /budget/catalog') return { status: 200, json: CATALOG }
    if (route === 'GET /budget/share-options') {
      const custom = new URL(request.url()).searchParams.get('custom_bps')
      return { status: 200, json: this.shareOptions(custom === null ? null : Number(custom)) }
    }
    if (route === 'GET /budget/banks')
      return { status: 200, json: { items: [{ name: BANK_NAME, country: 'FR', group: null, entities_count: 1 }], next_cursor: null } }
    if (route === 'GET /budget/bank-connections') return { status: 200, json: { items: this.connections.map((held) => this.seenBy(me, held)) } }

    const stale = this.staleDraft(me, request)
    if (seatId !== undefined && request.method() === 'PUT') {
      if (stale) return stale
      const amount = body.amount as Schemas['Montant']
      this.incomes.set(seatId, amount.amount_cents)
      this.plan.plan_version += 1
      return {
        status: 200,
        json: { seat_id: seatId, income: amount, plan_version: this.plan.plan_version, auto_accepted: false, proposal_id: null } satisfies Answer<
          '/api/v1/budget/seats/{seat_id}/income',
          'put'
        >,
      }
    }
    if (route === 'PATCH /budget/plan') {
      if (stale) return stale
      Object.assign(this.plan, { step: body.step, theme: body.theme, plan_version: this.plan.plan_version + 1 })
      const { step, theme, plan_version } = this.plan
      return { status: 200, json: { step, theme, plan_version } satisfies Answer<'/api/v1/budget/plan', 'patch'> }
    }
    if (route === 'POST /budget/charges') {
      const said = body as Schemas['ChargeDite']
      const charge: Charge = { code: null, due_month: null, owner_seat_id: null, ...said, version: 1 }
      this.plan.charges.push(charge)
      this.plan.plan_version += 1
      return {
        status: 201,
        json: { ...charge, outcome: 'created', auto_accepted: false, proposal_id: null } satisfies Answer<'/api/v1/budget/charges', 'post', 201>,
      }
    }
    if (route === 'PUT /budget/share') {
      if (stale) return stale
      const share_rule = body.rule as Schemas['RegleDePartage']['rule']
      Object.assign(this.plan, { share_rule, plan_version: this.plan.plan_version + 1 })
      return {
        status: 200,
        json: { share_rule, plan_version: this.plan.plan_version, auto_accepted: false, proposal_id: null } satisfies Answer<'/api/v1/budget/share', 'put'>,
      }
    }
    if (route === 'POST /budget/plan-validations') {
      if (body.plan_version !== this.plan.plan_version) return problem(409, 'plan_perime', { draft: this.setup(me) })
      // L'API ne touche pas à l'étape du brouillon en le posant : elle reste au partage.
      this.plan.state = 'posed'
      return {
        status: 201,
        json: { state: 'posed', plan_version: this.plan.plan_version, tracking_from: '2026-11-01', transfers_from: '2026-12-01' } satisfies Answer<
          '/api/v1/budget/plan-validations',
          'post',
          201
        >,
      }
    }
    if (route === 'POST /budget/bank-authorizations') {
      const authorization = { id: body.id as string, token: `${randomUUID()}.${randomBytes(32).toString('base64url')}`, ownerId: me.id, used: false }
      this.authorizations.push(authorization)
      const back = new URL('/budget/banque/retour', request.headers().origin ?? request.url()).href
      return {
        status: 201,
        json: {
          id: authorization.id,
          url: `${TEST_BANK}/accord?state=${authorization.token}&redirect_uri=${encodeURIComponent(back)}`,
          expires_at: '2026-11-13T21:00:00Z',
          disclosure: {
            automatic_reads_per_day: 2,
            balance: true,
            consent_days: 180,
            manual_refresh: true,
            max_unattended_reads_per_24h: 4,
            min_reads_per_day: 1,
          },
        } satisfies Answer<'/api/v1/budget/bank-authorizations', 'post', 201>,
      }
    }
    if (route === 'POST /budget/bank-authorizations/returns') return this.bankReturn(body)
    if (connectionId !== undefined && request.method() === 'PUT') return this.chooseAccounts(me, connectionId, request, body)
    if (route === 'POST /budget/bank-readings') {
      const now = '2026-11-13T20:00:00Z'
      const connection = this.connections.find(({ connection: { id } }) => id === body.connection_id)?.connection
      if (connection === undefined) return problem(404, 'introuvable')
      connection.state = 'connected'
      connection.read_state = 'ok'
      return {
        status: 201,
        json: {
          id: body.id as string,
          connection_id: connection.id,
          account_id: null,
          outcome: 'ok',
          new_operations: FIRST_READING_OPERATIONS,
          pages: 1,
          pending: 0,
          started_at: now,
          finished_at: now,
          with_person: true,
        } satisfies Answer<'/api/v1/budget/bank-readings', 'post', 201>,
      }
    }
    return problem(404, 'introuvable')
  }

  /** Le brouillon a changé depuis la lecture de l'écran (`If-Match`) : l'API refuse et rend le brouillon à jour. */
  private staleDraft(me: Person, request: Request): Reply | null {
    const ifMatch = request.headers()['if-match']
    if (ifMatch === undefined || !['PUT', 'PATCH'].includes(request.method()) || ifMatch === `"v${this.plan.plan_version}"`) return null
    return problem(409, 'plan_perime', { draft: this.setup(me) })
  }

  /** Le jeton est échangé une fois : rejoué, inconnu ou d'un autre, l'API répond `404` et rien n'est branché. */
  private bankReturn(body: Record<string, unknown>): Reply {
    const authorization = this.authorizations.find(({ token }) => token === body.state)
    if (authorization === undefined || authorization.used) return problem(404, 'demande_introuvable')
    authorization.used = true
    if (body.error !== undefined) return { status: 200, json: { outcome: 'refused' } satisfies Answer<'/api/v1/budget/bank-authorizations/returns', 'post'> }
    const owner = this.person(authorization.ownerId)
    const connection: Connection = {
      id: authorization.id,
      version: 1,
      account_use: 'joint',
      state: 'choosing_account',
      read_state: null,
      valid_until: '2027-05-12T20:00:00Z',
      can_manage: true,
      owner: { first_name: owner.firstName, is_me: false },
      accounts: JOINT_ACCOUNTS.map((last4) => ({ id: randomUUID(), last4, kind: 'CACC', chosen: false })),
    }
    this.connections.push({ ownerId: owner.id, connection })
    return { status: 200, json: { outcome: 'received' } satisfies Answer<'/api/v1/budget/bank-authorizations/returns', 'post'> }
  }

  private chooseAccounts(me: Person, id: string, request: Request, body: Record<string, unknown>): Reply {
    const held = this.connections.find(({ connection }) => connection.id === id)
    if (held === undefined) return problem(404, 'introuvable')
    const { connection } = held
    if (request.headers()['if-match'] !== `"v${connection.version}"`) return problem(412, 'version_perimee')
    const chosen = body.account_ids as string[]
    connection.accounts = connection.accounts.filter((account) => chosen.includes(account.id)).map((account) => ({ ...account, chosen: true }))
    connection.state = 'reading'
    connection.read_state = 'running'
    connection.version += 1
    return { status: 200, json: this.seenBy(me, held) satisfies Answer<'/api/v1/budget/bank-connections/{id}/accounts', 'put'> }
  }

  private seenBy(me: Person, { ownerId, connection }: { ownerId: string; connection: Connection }): Connection {
    return { ...connection, owner: { ...connection.owner, is_me: ownerId === me.id } }
  }

  private person(id: string) {
    const person = this.people.find((other) => other.id === id)
    if (person === undefined) throw new Error(`personne inconnue du monde Budget : ${id}`)
    return person
  }

  private seatOf(whose: SeedCharge['whose']) {
    return whose === 'shared' ? null : this.people[whose === 'sam' ? 0 : 1].seatId
  }

  private chargeOf({ cents, whose, ...said }: SeedCharge): Charge {
    const owner = this.seatOf(whose)
    return {
      ...said,
      id: randomUUID(),
      scope: owner === null ? 'shared' : 'seat',
      owner_seat_id: owner,
      amount: euros(cents),
      due_month: said.period === 'month' ? null : 1,
      nature: 'fixed',
      version: 1,
    }
  }

  private describe(me: Person): Answer<'/api/v1/me', 'get'> {
    const other = this.people.find((person) => person !== me)!
    return {
      id: me.id,
      email: me.email,
      display_name: me.firstName,
      role: me === this.people[0] ? 'owner' : 'member',
      household: { id: 'f1', name: 'Foyer de Sam et Léa' },
      other_member_first_name: other.firstName,
      left_household_at: null,
      left_reason: null,
      scheduled_deletion_at: null,
    }
  }

  private setup(me: Person): Setup {
    const places = this.people.map(({ seatId, firstName }, index) => {
      const income = this.incomes.get(seatId) ?? null
      return {
        id: seatId,
        slot: index + 1,
        display_name: firstName,
        is_me: seatId === me.seatId,
        linked: true,
        income: income === null ? null : euros(income),
        income_confirmed: this.plan.state === 'posed' && seatId === this.people[0].seatId,
        share_accepted: this.plan.state === 'posed' && seatId === this.people[0].seatId,
      }
    })
    const posedCodes = new Set(this.plan.charges.map(({ code }) => code))
    return {
      ...this.plan,
      places,
      forgotten: FORGOTTEN.filter(({ code }) => !posedCodes.has(code)),
      totals: {
        shared: euros(this.monthlyOf((charge) => charge.scope === 'shared')),
        seats: places.map(({ id }) => ({ seat_id: id, own: euros(this.monthlyOf((charge) => charge.owner_seat_id === id)) })),
      },
    }
  }

  private monthlyOf(counted: (charge: Charge) => boolean) {
    return this.plan.charges.filter(counted).reduce((total, charge) => total + monthly(charge), 0)
  }

  /**
   * Les parts de chaque règle (B4), en centimes : selon les revenus, au prorata, le reste du centime à la seconde place ; moitié-moitié ;
   * « Autre » à la part de la première place (`customBps`, en points de base). L'effort est la part du salaire, arrondie.
   */
  private shareOptions(customBps: number | null): Answer<'/api/v1/budget/share-options', 'get'> {
    const total = this.monthlyOf((charge) => charge.scope === 'shared')
    const incomes = this.people.map(({ seatId }) => this.incomes.get(seatId) ?? 0)
    const earned = incomes[0]! + incomes[1]!
    const rule = (name: Schemas['RegleDePartage']['rule'], firstBps: number | null): Schemas['RegleDePartage'] => {
      if (firstBps === null) return { rule: name, available: false, sum: null, parts: [] }
      const first = Math.round((total * firstBps) / 10_000)
      return {
        rule: name,
        available: true,
        sum: euros(total),
        parts: [first, total - first].map((cents, index) => ({
          seat_id: this.people[index]!.seatId,
          slot: index + 1,
          share: euros(cents),
          effort_percent: incomes[index] ? Math.round((cents / incomes[index]) * 100) : null,
        })),
      }
    }
    return {
      total: euros(total),
      custom_bps: customBps,
      rules: [
        rule('income', earned === 0 ? null : (incomes[0]! / earned) * 10_000),
        rule('half', 5_000),
        ...(customBps === null ? [] : [rule('custom', customBps)]),
      ],
    }
  }

  /** L'état du Budget (B1) : ici, seulement ce que les scénarios de la mise en place et de la banque lisent ; le reste est vide. */
  private budgetState(me: Person): Answer<'/api/v1/me/budget', 'get'> {
    const other = this.people.find((person) => person !== me)!
    const posed = this.plan.state === 'posed'
    const started = this.plan.plan_version > 1 || this.plan.step !== 'incomes'
    const held = this.connections.find(({ connection }) => connection.state === 'connected')
    const connected = held?.connection
    return {
      today: '2026-11-13',
      month: '2026-11',
      days_left: 18,
      currency: 'EUR',
      setup: {
        state: posed ? 'posed' : started ? 'drafting' : 'not_posed',
        started,
        step: this.plan.step,
        theme: this.plan.theme,
        tracking_from: null,
        transfers_from: null,
      },
      partner: { joined: true, first_name: other.firstName },
      my_share: null,
      pending_for_me: { proposal: null, advances_to_confirm: [] },
      bubble: null,
      to_finish: null,
      transfers: [],
      next_transfers: [],
      transfers_focus: 'current',
      calendar: { state: 'open', prepared_on: null, next_prepare_on: '2026-11-29' },
      month_paid: false,
      advances: [],
      double_payments: [],
      posts: [],
      fixed: { passed: 0, total: 0, items: [] },
      to_sort: { count: 0, pending_at_bank: 0, household: 0, personal_mine: 0 },
      set_aside: { total: euros(0), leftover_to_decide: euros(0), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
      leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposer: null, effective_month: null, rule: 'ask' },
      personal: { any_connected: false, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: false } },
      review: { month: '2026-10', state: 'not_due', defaulted: false, reason: 'review', figures_read_at: null },
      bank: {
        state: connected ? 'connected' : 'none',
        bank_name: connected ? BANK_NAME : null,
        granted_by: held ? { first_name: this.person(held.ownerId).firstName, is_me: held.ownerId === me.id } : null,
        valid_until: connected?.valid_until ?? null,
        access_days_left: connected ? 180 : null,
        can_take_over: false,
        unreachable_since: null,
        consents: [],
      },
      tile: { state: 'not_set' },
    }
  }
}
