import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'
import { describe, euros, householdOf, monthlyOf, problem, serveApi, settingsOf, type Answer, type Person, type Reply, type Schemas, type SeenRequest } from './budget-api.ts'
import { CATALOG } from './budget-world.ts'

/*
 * Le monde du point (spec du monde Budget, § 10 et § 19, scénarios 12, 32, 33 et 34) : le 1er décembre, novembre est bouclé avec
 * 60 € de reste ; Sam et Léa ont chacun versé leur virement de décembre. L'API simulée tient le point, la question du reste, la
 * règle « Le reste du mois » et la proposition qui attend l'autre, et calcule ce que l'écran lit (B1, B10, les réglages) à partir de
 * cet état : les parts du reste, comme le reste lui-même, viennent d'elle. Le monde garde chaque requête reçue (`writesTo`).
 */

type BudgetState = Answer<'/api/v1/me/budget', 'get'>
type Review = Schemas['PointDuMois']
type Question = Schemas['QuestionDuReste']
type Choice = Schemas['ReponseProposee']['choice']
type Rule = Schemas['ResteCourant']['rule']

const BANK_NAME = 'Banque d’essai'
const TODAY = '2026-12-01'
const MONTH = '2026-12'
const REVIEWED = '2026-11'
/** Le premier virement pas encore préparé : celui que « Le déduire » ferait baisser. */
const DEDUCT_MONTH = '2027-01'
const READ_AT = '2026-11-30T20:00:00Z'
/** Ce que le compte joint a pour finir décembre : le reste de novembre, mis de côté, n'y compte pas (§ 10). */
const TO_FINISH = 102_000
/** « Gardés pour Copropriété » : l'échéance de janvier se met de côté chaque mois. */
const KEPT_FOR_CONDO = 8_000

type SeedCharge = Pick<Schemas['Charge'], 'code' | 'label' | 'theme'>

interface ReviewedPost extends SeedCharge {
  planned: number
  spent: number
}

/** Les postes de novembre : chacun reste sous son prévu, 60 € en tout. */
const NOVEMBER: readonly ReviewedPost[] = [
  { code: 'groceries', label: 'Courses', theme: 4, planned: 50_000, spent: 47_000 },
  { code: 'restaurants', label: 'Restaurants', theme: 4, planned: 20_000, spent: 18_800 },
  { code: 'outings', label: 'Sorties et culture', theme: 6, planned: 10_000, spent: 9_400 },
  { code: null, label: 'Fast-food à emporter', theme: 4, planned: 8_000, spent: 6_800 },
]
/** Les charges fixes du foyer, à deux : 1 200 € par mois, dont la copropriété, 240 € par trimestre. */
const FIXED_CHARGES: readonly (SeedCharge & Pick<Schemas['Charge'], 'period'> & { cents: number })[] = [
  { code: 'rent', label: 'Loyer ou crédit', theme: 1, period: 'month', cents: 100_000 },
  { code: 'electricity', label: 'Électricité', theme: 1, period: 'month', cents: 12_000 },
  { code: 'condo', label: 'Copropriété', theme: 1, period: 'quarter', cents: 24_000 },
]
const FIXED = 120_000
/** Les revenus de Sam et de Léa : le partage « selon les revenus » leur donne 65 % et 35 %. */
const INCOMES = [260_000, 140_000] as const
/** Les parts du reste, que l'API calcule selon les revenus (2 600 € et 1 400 €) : 39 € et 21 €. */
const SHARES = [3_900, 2_100] as const
const TRANSFERS = [69_100, 37_200] as const

/** La proposition qui attend l'autre : sa réponse au reste, et son auteur. */
interface OpenProposal {
  id: string
  author: Person
  choice: Choice
  always: boolean
}

/** Le changement de la règle « Le reste du mois » qui attend l'autre (B11). */
interface RuleProposal {
  id: string
  author: Person
  rule: Rule
}

/**
 * La règle du foyer pour le reste au début du scénario : « on demande », ou « Toujours : le déduire », dite à un point d'avant. Les
 * autres règles ne sont pas jouées : au coussin, l'API range le reste sans question (§ 10), ce que ce monde ne simule pas.
 */
export interface ReviewStart {
  rule: Extract<Rule, 'ask' | 'deduct'>
}

export class ReviewWorld {
  private readonly requests: SeenRequest[] = []
  private readonly people: [Person, Person]
  private readonly posts = NOVEMBER.map((post) => ({ ...post, id: randomUUID() }))
  private review: Review
  private question: Question | null = null
  private proposal: OpenProposal | null = null
  private rule: Rule
  private ruleProposal: RuleProposal | null = null
  private readonly closedProposalIds = new Set<string>()
  private readonly connectionId = randomUUID()

  constructor({ rule }: ReviewStart = { rule: 'ask' }) {
    this.rule = rule
    this.people = [
      { id: randomUUID(), firstName: 'Sam', email: 'sam@exemple.fr', seatId: randomUUID() },
      { id: randomUUID(), firstName: 'Léa', email: 'lea@exemple.fr', seatId: randomUUID() },
    ]
    const planned = this.posts.reduce((total, { planned: cents }) => total + cents, FIXED)
    const spent = this.posts.reduce((total, { spent: cents }) => total + cents, FIXED)
    this.review = {
      month: REVIEWED,
      version: 1,
      state: 'due',
      missing_transfers: [],
      posts: this.posts.map(({ id, label, planned: plannedCents, spent: spentCents }) => ({
        charge_id: id,
        label,
        planned: euros(plannedCents),
        spent: euros(spentCents),
        gap: euros(spentCents - plannedCents),
        due_month: null,
      })),
      fixed: { planned: euros(FIXED), counted: euros(FIXED) },
      planned: euros(planned),
      spent: euros(spent),
      other: euros(0),
      leftover: euros(planned - spent),
      untaken_to_cushion: euros(0),
      shortfall: euros(0),
      cushion: euros(0),
      set_aside: euros(0),
      choices: { cover_from_cushion: false, pay_more: null },
      decision: null,
      figures_outdated: false,
      figures_read_at: READ_AT,
      to_sort_count: 0,
      validated_at: null,
      validated_by: null,
    }
  }

  get sam() {
    return this.people[0].id
  }

  get lea() {
    return this.people[1].id
  }

  /** Les requêtes reçues qui écrivent (`POST`, `PUT`, `PATCH`, `DELETE`) sur ce chemin, ou sous lui. */
  writesTo(prefix: string): readonly SeenRequest[] {
    return this.requests.filter(({ method, path }) => method !== 'GET' && path.startsWith(prefix))
  }

  async connect(context: BrowserContext, personId: string) {
    await serveApi(context, this.requests, (request, path, body) => this.answer(this.person(personId), request, path, body))
  }

  private answer(me: Person, request: Request, path: string, body: Record<string, unknown>): Reply {
    const route = `${request.method()} ${path}`
    const ifMatch = request.headers()['if-match']
    const [, questionId] = /^\/budget\/leftovers\/([^/]+)\/proposals$/.exec(path) ?? []
    const [, proposalId] = /^\/budget\/proposals\/([^/]+)\/answers$/.exec(path) ?? []

    if (route === 'GET /me') return { status: 200, json: describe(me, this.people) }
    if (route === 'GET /household') return { status: 200, json: householdOf(me, this.people) }
    if (route === 'GET /me/budget') return { status: 200, json: this.budgetState(me) }
    // Revenu du point par « Retour au budget », le pointeur est sur le lien de l'accueil, à la même place : le routeur le précharge.
    if (route === 'GET /me/today') return { status: 200, json: { ...AUJOURDHUI, day: TODAY } }
    if (route === 'GET /budget/advances') return { status: 200, json: { advances: [] } satisfies Answer<'/api/v1/budget/advances', 'get'> }
    if (route === 'GET /budget/operations') return { status: 200, json: { items: [], next_cursor: null } satisfies Answer<'/api/v1/budget/operations', 'get'> }
    if (route === `GET /budget/reviews/${REVIEWED}`) return { status: 200, json: this.seenReview(me) }
    if (route === 'GET /budget/leftovers/current') return { status: 200, json: this.current(me) }
    if (route === `POST /budget/reviews/${REVIEWED}/validations`) return this.validate(me, ifMatch)
    if (route === 'GET /budget/setup') return { status: 200, json: this.setup(me) }
    if (route === 'GET /budget/settings') return { status: 200, json: settingsOf(this.setup(me)) }
    if (route === 'GET /budget/catalog') return { status: 200, json: CATALOG }
    if (route === 'GET /budget/share-options') return { status: 200, json: this.shareOptions() }
    if (route === 'GET /budget/proposals/current') return { status: 200, json: { proposal: null, last_answered: null } }
    if (route === 'GET /budget/bank-connections') return { status: 200, json: { items: [this.connection(me)] } }
    if (route === 'GET /budget/label-rules')
      return { status: 200, json: { items: [], next_cursor: null } satisfies Answer<'/api/v1/budget/label-rules', 'get'> }
    if (route === 'POST /budget/settings/leftover-rule-proposals') return this.proposeRule(me, body)
    if (questionId !== undefined && request.method() === 'POST') return this.propose(me, questionId, ifMatch, body)
    if (proposalId !== undefined && request.method() === 'POST') return this.answerProposal(me, proposalId, body)
    return problem(404, 'introuvable')
  }

  /**
   * Le bouton du bas : le point validé ouvre la question du reste, posée aux deux ; avec « Toujours : le déduire », l'API la décide
   * seule, sans question (§ 10).
   */
  private validate(me: Person, ifMatch: string | undefined): Reply {
    if (ifMatch !== `"v${this.review.version}"`) return problem(412, 'version_perimee')
    if (this.review.state === 'done') return { status: 200, json: this.seenReview(me) }
    Object.assign(this.review, {
      state: 'done',
      version: this.review.version + 1,
      validated_at: `${TODAY}T08:00:00Z`,
      validated_by: { first_name: me.firstName, is_me: true },
      set_aside: this.review.leftover,
    })
    this.question = {
      id: randomUUID(),
      version: 1,
      state: 'to_decide',
      amount: this.review.leftover,
      months: [REVIEWED],
      shares: this.people.map((person, slot) => ({
        person: { first_name: person.firstName, is_me: false },
        seat_id: person.seatId,
        slot,
        amount: euros(SHARES[slot]!),
        taken: euros(0),
      })),
      deduct_month: DEDUCT_MONTH,
      to_cushion: euros(0),
      ...(this.rule === 'deduct'
        ? { state: 'decided', choice: 'deduct', by_rule: true, effective_month: DEDUCT_MONTH }
        : { choice: null, by_rule: false, effective_month: null }),
      proposed_choice: null,
      proposed_always: null,
      proposal_id: null,
      proposer: null,
      last_refusal: null,
    }
    return { status: 201, json: this.seenReview(me) }
  }

  /** Une réponse au reste, sur la version de la question lue : elle attend l'accord de l'autre, rien ne change avant. */
  private propose(me: Person, id: string, ifMatch: string | undefined, body: Record<string, unknown>): Reply {
    const question = this.question
    if (question === null || question.id !== id) return problem(404, 'introuvable')
    if (ifMatch !== `"v${question.version}"`) return problem(412, 'version_perimee')
    if (question.state !== 'to_decide') return problem(409, 'proposition_en_cours')
    this.proposal = { id: randomUUID(), author: me, choice: body.choice as Choice, always: body.always === true }
    Object.assign(question, { state: 'proposed', version: question.version + 1, proposal_id: this.proposal.id })
    return { status: 201, json: this.current(me) satisfies Answer<'/api/v1/budget/leftovers/{leftover_id}/proposals', 'post', 201> }
  }

  /**
   * Changer la règle « Le reste du mois » est une proposition à l'autre ; l'auteur qui change d'avis remplace la sienne. Elle attend
   * tant qu'une autre, sur le reste ou sur sa règle, n'a pas sa réponse.
   */
  private proposeRule(me: Person, body: Record<string, unknown>): Reply {
    const rule = body.rule as Rule
    if (this.ruleProposal?.author === me && this.ruleProposal.rule === rule) return { status: 200, json: this.current(me) }
    if (this.proposal !== null || (this.ruleProposal !== null && this.ruleProposal.author !== me)) return problem(409, 'proposition_en_cours')
    if (rule === this.rule) return problem(409, 'regle_inchangee')
    if (this.ruleProposal !== null) this.closedProposalIds.add(this.ruleProposal.id)
    this.ruleProposal = { id: randomUUID(), author: me, rule }
    return { status: 201, json: this.current(me) satisfies Answer<'/api/v1/budget/settings/leftover-rule-proposals', 'post', 201> }
  }

  /** « D'accord » ou « Non » de l'autre, à une réponse au reste ou à un changement de règle ; l'auteur ne répond pas au sien. */
  private answerProposal(me: Person, id: string, body: Record<string, unknown>): Reply {
    if (this.closedProposalIds.has(id)) return problem(409, 'proposition_close')
    if (this.ruleProposal?.id === id) return this.answerRule(me, this.ruleProposal, body)
    const { proposal, question } = this
    if (proposal === null || question === null || proposal.id !== id) return problem(404, 'introuvable')
    if (proposal.author === me) return problem(403, 'auteur_ne_repond_pas')
    this.proposal = null
    this.closedProposalIds.add(id)
    // Acceptée avec « Toujours pareil », la réponse devient la règle du foyer pour les points suivants (§ 10).
    if (body.answer === 'accept' && proposal.always) this.rule = proposal.choice
    if (body.answer === 'accept') {
      Object.assign(question, {
        state: 'decided',
        choice: proposal.choice,
        effective_month: proposal.choice === 'deduct' ? question.deduct_month : null,
      })
    } else {
      Object.assign(question, { state: 'to_decide', last_refusal: { by: { first_name: me.firstName, is_me: false }, choice: proposal.choice } })
    }
    Object.assign(question, { version: question.version + 1, proposal_id: null })
    return this.answered(body)
  }

  /** Acceptée, la règle vaut dès le prochain point validé ; refusée, celle du foyer reste. */
  private answerRule(me: Person, proposal: RuleProposal, body: Record<string, unknown>): Reply {
    if (proposal.author === me) return problem(403, 'auteur_ne_repond_pas')
    this.ruleProposal = null
    this.closedProposalIds.add(proposal.id)
    if (body.answer === 'accept') this.rule = proposal.rule
    return this.answered(body)
  }

  private answered(body: Record<string, unknown>): Reply {
    const state = body.answer === 'accept' ? 'accepted' : 'refused'
    return { status: 201, json: { state } satisfies Answer<'/api/v1/budget/proposals/{proposition_id}/answers', 'post', 201> }
  }

  private seen(person: Schemas['PersonneNommee'] | null, me: Person): Schemas['PersonneNommee'] | null {
    return person && { ...person, is_me: person.first_name === me.firstName }
  }

  private seenReview(me: Person): Review {
    return { ...this.review, validated_by: this.seen(this.review.validated_by, me) }
  }

  /** La question du reste vue par `me` : son auteur, et les parts, la sienne marquée. */
  private seenQuestion(me: Person): Question | null {
    const question = this.question
    if (question === null) return null
    return {
      ...question,
      proposer: this.proposal && { first_name: this.proposal.author.firstName, is_me: this.proposal.author === me },
      proposed_choice: this.proposal?.choice ?? null,
      proposed_always: this.proposal?.always ?? null,
      shares: question.shares.map((share) => ({ ...share, person: this.seen(share.person, me)! })),
      last_refusal: question.last_refusal && { ...question.last_refusal, by: this.seen(question.last_refusal.by, me)! },
    }
  }

  private current(me: Person): Schemas['ResteCourant'] {
    const ruleProposal = this.ruleProposal && {
      id: this.ruleProposal.id,
      proposer: { first_name: this.ruleProposal.author.firstName, is_me: this.ruleProposal.author === me },
      rule: this.ruleProposal.rule,
    }
    return { leftover: this.seenQuestion(me), rule: this.rule, rule_proposal: ruleProposal, rule_refusal: null, untaken_to_cushion: null }
  }

  /** La proposition, sur le reste ou sur sa règle, à laquelle `me` doit répondre. */
  private pendingFor(me: Person): Schemas['PropositionAFaire'] | null {
    const created_at = `${TODAY}T08:05:00Z`
    const { proposal, ruleProposal } = this
    if (proposal !== null && proposal.author !== me)
      return { id: proposal.id, kind: 'leftover', author: { first_name: proposal.author.firstName, is_me: false }, created_at }
    if (ruleProposal !== null && ruleProposal.author !== me) {
      return { id: ruleProposal.id, kind: 'leftover_rule', author: { first_name: ruleProposal.author.firstName, is_me: false }, created_at }
    }
    return null
  }

  /** Ce que la bulle dit d'abord : la proposition de l'autre, puis le point et la question à décider, puis le mois rangé. */
  private bubble(me: Person): BudgetState['bubble'] {
    const quiet = { amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null, proposal_id: null }
    if (this.pendingFor(me) !== null) return { ...quiet, situation: 'plan_change_to_answer' }
    if (this.review.state === 'due' || this.question?.state === 'to_decide') return { ...quiet, situation: 'month_review', month: REVIEWED }
    return { ...quiet, situation: 'all_sorted' }
  }

  /** Le reste de novembre, mis de côté : à décider tant que la réponse n'est pas acceptée, puis selon elle. */
  private setAside(): BudgetState['set_aside'] {
    const amount = this.question?.amount.amount_cents ?? 0
    const decided = this.question?.state === 'decided' ? this.question.choice : null
    return {
      total: euros(KEPT_FOR_CONDO + amount),
      leftover_to_decide: euros(decided === null ? amount : 0),
      to_take: euros(decided === 'take' ? amount : 0),
      to_deduct: euros(decided === 'deduct' ? amount : 0),
      prepaid_transfers: euros(0),
    }
  }

  /** L'état du Budget (B1) vu par `me`, le 1er décembre. */
  private budgetState(me: Person): BudgetState {
    const other = me === this.people[0] ? this.people[1] : this.people[0]
    const question = this.seenQuestion(me)
    const setAside = this.setAside()
    const cushion = this.question?.state === 'decided' && this.question.choice === 'cushion' ? this.question.amount.amount_cents : 0
    const transfers = this.people
      .map((person, index): Schemas['Virement'] => ({
        id: randomUUID(),
        version: 2,
        forecast: false,
        calendar: 'open',
        month: MONTH,
        person: { first_name: person.firstName, is_me: person === me, color_slot: index + 1 },
        seat_id: person.seatId,
        amount: euros(TRANSFERS[index]!),
        state: 'received',
        tied_credits: [],
        announced_at: null,
        announced_source: null,
        received: euros(TRANSFERS[index]!),
        received_on: '2026-11-30',
        reminded_today: false,
        shortfalls: [],
      }))
      .sort((first, second) => Number(second.person.is_me) - Number(first.person.is_me))
    return {
      today: TODAY,
      month: MONTH,
      days_left: 30,
      currency: 'EUR',
      setup: { state: 'posed', started: true, step: null, theme: null, tracking_from: '2026-10-01', transfers_from: '2026-11-01' },
      partner: { joined: true, first_name: other.firstName },
      my_share: { state: 'accepted', amount: transfers[0]!.amount },
      pending_for_me: { proposal: this.pendingFor(me), advances_to_confirm: [] },
      bubble: this.bubble(me),
      to_finish: {
        mode: 'finish',
        state: 'ok',
        note: null,
        starts_on: null,
        amount: euros(TO_FINISH),
        per_day: euros(Math.floor(TO_FINISH / 30)),
        balance: euros(TO_FINISH + cushion + setAside.total.amount_cents),
        balance_kind: 'closingBooked',
        pending_debit: euros(0),
        reserved: {
          total: euros(KEPT_FOR_CONDO),
          items: [{ charge_id: randomUUID(), label: 'Copropriété', due_month: '2027-01', amount: euros(KEPT_FOR_CONDO) }],
        },
        cushion: euros(cushion),
        shortfalls: [],
        partial: false,
        read_at: READ_AT,
        read_state: 'fresh',
      },
      transfers,
      late_transfers: [],
      next_transfers: [],
      transfers_focus: 'current',
      calendar: { state: 'open', prepared_on: '2026-11-29', next_prepare_on: '2026-12-29' },
      month_paid: true,
      advances: [],
      double_payments: [],
      posts: this.posts.map(({ id, label, planned }) => ({ charge_id: id, label, spent: euros(0), planned: euros(planned), over_by: null, due_month: null })),
      fixed: { passed: 0, total: 3, items: [] },
      to_sort: { count: 0, pending_at_bank: 0, household: 0, personal_mine: 0 },
      set_aside: setAside,
      leftover: {
        state: question?.state ?? 'none',
        amount: question?.amount ?? null,
        choice: question?.choice ?? null,
        proposed_choice: question?.proposed_choice ?? null,
        proposed_always: question?.proposed_always ?? null,
        months: question?.months ?? [],
        proposer: question?.proposer ?? null,
        shares: question?.shares.map(({ person, amount }) => ({ person, amount })) ?? [],
        effective_month: question?.effective_month ?? null,
        rule: this.rule,
      },
      personal: { any_connected: false, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: false } },
      review: {
        month: REVIEWED,
        state: this.review.state,
        defaulted: false,
        reason: this.review.state === 'done' && this.question !== null ? 'leftover' : 'review',
        figures_read_at: READ_AT,
      },
      bank: {
        state: 'connected',
        bank_name: BANK_NAME,
        granted_by: { first_name: 'Sam', is_me: me === this.people[0] },
        valid_until: '2027-05-12T20:00:00Z',
        access_days_left: 162,
        can_take_over: false,
        unreachable_since: null,
        consents: [],
      },
      tile: { state: 'remaining', remaining_cents: TO_FINISH, month: MONTH },
    }
  }

  /** Le budget posé (B2), que lisent les réglages : les charges fixes et les postes, à deux, partagés selon les revenus. */
  private setup(me: Person): Schemas['Setup'] {
    const charge = (seed: SeedCharge, period: Schemas['Charge']['period'], cents: number, nature: Schemas['Charge']['nature'], id = randomUUID()) => ({
      ...seed,
      id,
      period,
      nature,
      scope: 'shared' as const,
      owner_seat_id: null,
      amount: euros(cents),
      monthly: monthlyOf({ amount: euros(cents), period }),
      due_month: period === 'month' ? null : 1,
      version: 1,
    })
    const charges = [
      ...FIXED_CHARGES.map(({ period, cents, ...seed }) => charge(seed, period, cents, 'fixed')),
      ...this.posts.map(({ id, code, label, theme, planned }) => charge({ code, label, theme }, 'month', planned, 'post', id)),
    ]
    return {
      state: 'posed',
      plan_version: 1,
      step: 'share',
      theme: null,
      month: MONTH,
      share_rule: 'income',
      charges,
      places: this.people.map(({ seatId, firstName }, index) => ({
        id: seatId,
        slot: index + 1,
        display_name: firstName,
        is_me: seatId === me.seatId,
        linked: true,
        color_slot: index + 1,
        income: euros(INCOMES[index]!),
        income_confirmed: true,
        income_editable: seatId === me.seatId,
        share_accepted: true,
      })),
      forgotten: [],
      totals: { shared: euros(this.review.planned.amount_cents), seats: this.people.map(({ seatId }) => ({ seat_id: seatId, own: euros(0) })) },
    }
  }

  /** Les parts de chaque règle de partage (B4) sur les charges à deux : 65 % et 35 % selon les revenus, ou moitié-moitié. */
  private shareOptions(): Answer<'/api/v1/budget/share-options', 'get'> {
    const total = this.review.planned.amount_cents
    const earned = INCOMES[0] + INCOMES[1]
    const rule = (name: 'income' | 'half', first: number): Schemas['RegleDePartage'] => ({
      rule: name,
      available: true,
      sum: euros(total),
      parts: [first, total - first].map((cents, index) => ({
        seat_id: this.people[index]!.seatId,
        slot: index + 1,
        share: euros(cents),
        effort_percent: Math.round((cents / INCOMES[index]!) * 100),
      })),
    })
    return { total: euros(total), custom_bps: null, rules: [rule('income', Math.round((total * INCOMES[0]) / earned)), rule('half', total / 2)] }
  }

  /** Le compte joint, branché par Sam. */
  private connection(me: Person): Schemas['ConnexionBancaire'] {
    const sam = me === this.people[0]
    return {
      id: this.connectionId,
      version: 1,
      account_use: 'joint',
      state: 'connected',
      read_state: 'ok',
      valid_until: '2027-05-12T20:00:00Z',
      can_manage: sam,
      owner: { first_name: 'Sam', is_me: sam },
      accounts: [{ id: randomUUID(), last4: '4821', kind: 'CACC', chosen: true }],
    }
  }

  private person(id: string) {
    const person = this.people.find((other) => other.id === id)
    if (person === undefined) throw new Error(`personne inconnue du monde du point : ${id}`)
    return person
  }
}
