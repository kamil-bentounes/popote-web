import { randomBytes, randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import { QUIET_POPOTE } from '../aides/popote.ts'
import { describe, euros, householdOf, monthlyOf, problem, serveApi, type Answer, type Person, type Reply, type Schemas, type SeenRequest } from './budget-api.ts'

/*
 * Le monde des scénarios du Budget (spec du monde Budget, § 19) : une seule API simulée, avec son état, et une banque d'essai aux
 * réponses fixées. Les réponses suivent `src/api/schema.d.ts`. Le monde garde chaque requête reçue : les critères y cherchent ce qui
 * part (`writesTo`), et ce qui ne part pas. Popote n'y comprend qu'une phrase, celle du critère 3 (`CONDO_SENTENCE`).
 */

type Setup = Schemas['Setup']
type Charge = Schemas['Charge']
type Connection = Schemas['ConnexionBancaire']
type Thread = Schemas['Thread']
type Segment = Schemas['ThreadMessage']['segments'][number]
/** Le mois du budget, à Paris, tel que l'API le rend. */
const MONTH = '2026-11'
/** La banque d'essai : son adresse, celle où l'API envoie la personne donner son accord. */
const TEST_BANK = 'https://banque-essai.exemple'
const BANK_NAME = 'Banque d’essai'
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
export const CATALOG: Schemas['Catalogue'] = {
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

/** « Le dire » (§ 5.2) : la charge que Popote en tire, à poser par « Tout valider », et ce qu'elle a converti. */
export const CONDO_SENTENCE = 'copro 240 par trimestre : à deux'
const CONDO: Schemas['DeclaredCharge'] = {
  label: 'Copropriété',
  code: 'condo',
  theme: 1,
  amount_cents: 24_000,
  period: 'quarter',
  due_month: 1,
  nature: 'fixed',
  scope: 'shared',
}
const CONDO_ANSWER: Segment[] = [
  { t: 'txt', v: 'La copro : je compte ' },
  { t: 'gras', v: '80\u00a0€ par mois' },
  { t: 'txt', v: '.' },
]
const NOT_UNDERSTOOD: Segment[] = [{ t: 'txt', v: 'Je n’ai pas compris.' }]

/**
 * Ce que dit la banque d'essai des comptes de Sam, selon l'usage de l'accès : l'API n'y propose pour le compte joint que des comptes
 * courants (§ 11.1), et pour un compte perso, un ou plusieurs à cocher (§ 11.6).
 */
const PROPOSED_ACCOUNTS = { joint: ['4821', '0937'], personal: ['5310', '2264'] } as const
/** Ce que la première lecture trouve : 90 jours du compte branché. */
const FIRST_READING_OPERATIONS = 37

type Returned = Answer<'/api/v1/budget/bank-authorizations/returns', 'post'>

interface Authorization {
  id: string
  token: string
  ownerId: string
  accountUse: Connection['account_use']
  purpose: Returned['purpose']
  supersedes: string | null
  aspsp: Returned['aspsp']
  used: boolean
}

// Le fil est daté de l'heure du navigateur, non de celle du monde : le front ne reprend que le fil qui a servi le jour même.
const summaryOf = (thread: Thread): Schemas['ThreadSummary'] => ({
  id: thread.id,
  expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  has_pending_block: thread.pending_block !== null,
  last_activity_at: new Date().toISOString(),
})

/** Le bloc `charges` que Popote compose pour les charges dites, à valider le jour même. */
function chargesBlock(lines: Schemas['DeclaredCharge'][]): Schemas['ChargesBlock'] {
  const day = new Date().toISOString().slice(0, 10)
  return {
    id: randomUUID(),
    version: 1,
    kind: 'charges',
    day,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    state: 'pending',
    can_validate: true,
    recompose_reason: null,
    content: { lines },
  }
}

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
  /** Les fils de Popote : seul Sam lui parle dans ce monde. */
  private readonly threads: Thread[] = []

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
      month: MONTH,
      share_rule: start.step === 'posed' ? 'income' : null,
      charges: ('charges' in start ? (start.charges ?? []) : []).map((seed) => this.chargeOf(seed)),
    }
  }

  get sam() {
    return this.people[0].id
  }

  get lea() {
    return this.people[1].id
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
    // Les fils sont ceux du monde : la liste au repos les cacherait.
    const { '/api/v1/threads': _threads, ...quiet } = QUIET_POPOTE
    await serveApi(context, this.requests, (request, path, body) => this.answer(personId, request, path, body), quiet)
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
    const [, threadId] = /^\/threads\/([^/]+)/.exec(path) ?? []
    const [, blockId] = /^\/threads\/[^/]+\/blocks\/([^/]+)\/validations$/.exec(path) ?? []

    if (route === 'GET /me') return { status: 200, json: describe(me, this.people) }
    if (route === 'GET /household') return { status: 200, json: householdOf(me, this.people) }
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
    if (route === 'GET /threads')
      return { status: 200, json: { items: this.threads.map(summaryOf), next_cursor: null } satisfies Schemas['Page_ThreadSummary_'] }
    if (route === 'POST /threads') return this.openThread()
    if (threadId !== undefined) {
      const thread = this.threads.find(({ id }) => id === threadId)
      if (thread === undefined) return problem(404, 'fil_introuvable')
      if (route === `GET /threads/${threadId}`) return { status: 200, json: thread }
      if (route === `POST /threads/${threadId}/messages`) return this.playTurn(thread, body)
      if (route === `POST /threads/${threadId}/blocks/${blockId}/validations`) return this.validateCharges(thread, blockId!, body)
    }

    const stale = this.staleDraft(me, request)
    if (seatId !== undefined && request.method() === 'PUT') {
      if (!this.canSayIncome(me, seatId)) return problem(403, 'revenu_de_l_autre')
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
      // Comme l'API : l'étape et le thème ne changent aucun virement, la version du brouillon reste la même.
      Object.assign(this.plan, { step: body.step, theme: body.theme })
      const { step, theme, plan_version } = this.plan
      return { status: 200, json: { step, theme, plan_version } satisfies Answer<'/api/v1/budget/plan', 'patch'> }
    }
    if (route === 'POST /budget/charges') {
      const said = body as Schemas['ChargeDite']
      // Dite deux fois, une charge n'en fait qu'une : même pastille, même nom, même propriétaire et même montant (un autre montant,
      // `409 charge_existe`, n'est pas joué ici).
      const same = this.plan.charges.find(
        (known) =>
          known.code === (said.code ?? null) &&
          known.label === said.label &&
          known.owner_seat_id === (said.owner_seat_id ?? null) &&
          known.amount.amount_cents === said.amount.amount_cents,
      )
      if (same !== undefined)
        return {
          status: 200,
          json: { ...same, outcome: 'already_exists', auto_accepted: false, proposal_id: null } satisfies Answer<'/api/v1/budget/charges', 'post'>,
        }
      const charge: Charge = { code: null, due_month: null, owner_seat_id: null, ...said, monthly: monthlyOf(said), version: 1 }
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
      const authorization: Authorization = {
        id: body.id as string,
        token: `${randomUUID()}.${randomBytes(32).toString('base64url')}`,
        ownerId: me.id,
        accountUse: body.account_use as Connection['account_use'],
        purpose: body.purpose as Returned['purpose'],
        supersedes: (body.supersedes as string | undefined) ?? null,
        // Renouveler et reprendre gardent la banque de l'accès remplacé : le monde n'en a qu'une.
        aspsp: (body.aspsp as Returned['aspsp'] | undefined) ?? { name: BANK_NAME, country: 'FR' },
        used: false,
      }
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

  private openThread(): Reply {
    const thread: Thread = { id: randomUUID(), messages: [], pending_block: null, last_block: null, last_turn: null }
    this.threads.unshift(thread)
    return { status: 201, json: { id: thread.id } }
  }

  /** Un tour, rendu en JSON (le front lit aussi bien un flux) : la phrase du critère 3 propose sa charge, qui attend « Tout valider ». */
  private playTurn(thread: Thread, body: Record<string, unknown>): Reply {
    const text = String(body.text)
    const understood = text === CONDO_SENTENCE
    const segments = understood ? CONDO_ANSWER : NOT_UNDERSTOOD
    const block = understood ? chargesBlock([CONDO]) : null
    const at = new Date().toISOString()
    thread.messages.push({ role: 'person', at, segments: [{ t: 'txt', v: text }], block_ref: null, action: null, turn_id: null })
    thread.messages.push({ role: 'assistant', at, segments, block_ref: block && { id: block.id, version: block.version }, action: null, turn_id: String(body.turn_id) })
    if (block) Object.assign(thread, { pending_block: block, last_block: block })
    thread.last_turn = { state: 'finished', issue: null }
    const reply: Schemas['TurnReply'] = {
      turn_id: String(body.turn_id),
      segments,
      action: null,
      mode: 'normal',
      back_at: null,
      reduced_reason: null,
      remaining_today: null,
      served_by: null,
    }
    return { status: 200, json: reply }
  }

  /** « Tout valider », à la version vue : les charges du bloc, toutes à deux ici, sont posées dans le brouillon, ensemble, une fois. */
  private validateCharges(thread: Thread, id: string, body: Record<string, unknown>): Reply {
    const block = thread.last_block
    if (block?.id !== id || block.kind !== 'charges') return problem(404, 'bloc_introuvable')
    if (body.action !== 'valider' || body.version !== block.version) return problem(409, 'bloc_version_perimee', { block })
    if (block.state === 'pending') {
      for (const { amount_cents, scope: _shared, ...said } of block.content.lines) {
        const amount = euros(amount_cents)
        this.plan.charges.push({ ...said, id: randomUUID(), scope: 'shared', owner_seat_id: null, amount, monthly: monthlyOf({ amount, period: said.period }), version: 1 })
      }
      this.plan.plan_version += 1
      Object.assign(thread, { pending_block: null, last_block: { ...block, state: 'validated' } })
    }
    return { status: 200, json: { block: thread.last_block!, meal_entry: null, advance: null } satisfies Schemas['BlockValidated'] }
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
    // L'API rend avec l'issue la demande qu'elle termine.
    const request = { account_use: authorization.accountUse, purpose: authorization.purpose, supersedes: authorization.supersedes, aspsp: authorization.aspsp }
    if (body.error !== undefined) return { status: 200, json: { outcome: 'refused', ...request } satisfies Returned }
    const owner = this.person(authorization.ownerId)
    const connection: Connection = {
      id: authorization.id,
      version: 1,
      account_use: authorization.accountUse,
      state: 'choosing_account',
      read_state: null,
      valid_until: '2027-05-12T20:00:00Z',
      can_manage: true,
      owner: { first_name: owner.firstName, is_me: false },
      accounts: PROPOSED_ACCOUNTS[authorization.accountUse].map((last4) => ({ id: randomUUID(), last4, kind: 'CACC', chosen: false })),
    }
    this.connections.push({ ownerId: owner.id, connection })
    return { status: 200, json: { outcome: 'received', ...request } satisfies Returned }
  }

  /** Le choix des comptes, avec la case que la personne a cochée : `confirm_joint` pour le joint, `confirm_personal` pour un perso. */
  private chooseAccounts(me: Person, id: string, request: Request, body: Record<string, unknown>): Reply {
    const held = this.connections.find(({ connection }) => connection.id === id)
    if (held === undefined) return problem(404, 'introuvable')
    const { connection } = held
    if (request.headers()['if-match'] !== `"v${connection.version}"`) return problem(412, 'version_perimee')
    const expected = `confirm_${connection.account_use}`
    if (body.confirmation !== expected) return problem(422, 'confirmation_requise', { expected })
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
      monthly: monthlyOf({ amount: euros(cents), period: said.period }),
      due_month: said.period === 'month' ? null : 1,
      nature: 'fixed',
      version: 1,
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
        color_slot: index + 1,
        income: income === null ? null : euros(income),
        income_confirmed: this.incomeConfirmed(seatId),
        income_editable: this.canSayIncome(me, seatId),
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

  private incomeConfirmed(seatId: string) {
    return this.plan.state === 'posed' && seatId === this.people[0].seatId
  }

  /** Comme l'API (`budget_peut_dire_le_revenu`) : son propre revenu ; celui de l'autre pour Sam, qui a ouvert le brouillon, tant qu'il n'est pas confirmé. */
  private canSayIncome(me: Person, seatId: string) {
    return seatId === me.seatId || (me === this.people[0] && !this.incomeConfirmed(seatId))
  }

  private monthlyOf(counted: (charge: Charge) => boolean) {
    return this.plan.charges.filter(counted).reduce((total, charge) => total + charge.monthly.amount_cents, 0)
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
      month: MONTH,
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
      late_transfers: [],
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
      leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposed_choice: null, proposed_always: null, proposer: null, effective_month: null, rule: 'ask' },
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
