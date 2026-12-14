import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import { AUJOURDHUI } from '../aides/aujourdhui.ts'
import { describe, euros, problem, serveApi, type Answer, type Person, type Reply, type Schemas, type SeenRequest } from './budget-api.ts'

/*
 * Le monde du point (spec du monde Budget, § 10 et § 19, scénarios 12, 32 et 33) : le 1er décembre, novembre est bouclé avec 60 €
 * de reste ; Sam et Léa ont chacun versé leur virement de décembre. L'API simulée tient le point, la question du reste et la
 * proposition qui attend l'autre, et calcule ce que l'écran lit (B1, B10) à partir de cet état : les parts du reste, comme le reste
 * lui-même, viennent d'elle. Le monde garde chaque requête reçue (`writesTo`).
 */

type BudgetState = Answer<'/api/v1/me/budget', 'get'>
type Review = Schemas['PointDuMois']
type Question = Schemas['QuestionDuReste']
type Choice = Schemas['ReponseProposee']['choice']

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

interface ReviewedPost {
  label: string
  planned: number
  spent: number
}

/** Les postes de novembre : chacun reste sous son prévu, 60 € en tout. */
const NOVEMBER: readonly ReviewedPost[] = [
  { label: 'Courses', planned: 50_000, spent: 47_000 },
  { label: 'Restaurants', planned: 20_000, spent: 18_800 },
  { label: 'Sorties et culture', planned: 10_000, spent: 9_400 },
  { label: 'Fast-food à emporter', planned: 8_000, spent: 6_800 },
]
const FIXED = 120_000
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

export class ReviewWorld {
  private readonly requests: SeenRequest[] = []
  private readonly people: [Person, Person]
  private readonly posts = NOVEMBER.map((post) => ({ ...post, id: randomUUID() }))
  private review: Review
  private question: Question | null = null
  private proposal: OpenProposal | null = null
  private readonly closedProposalIds = new Set<string>()

  constructor() {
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
      posts: this.posts.map(({ id, label, planned: plannedCents, spent: spentCents }) => ({
        charge_id: id,
        label,
        planned: euros(plannedCents),
        spent: euros(spentCents),
        gap: euros(spentCents - plannedCents),
      })),
      fixed: { planned: euros(FIXED), counted: euros(FIXED) },
      planned: euros(planned),
      spent: euros(spent),
      other: euros(0),
      leftover: euros(planned - spent),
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
    if (route === 'GET /me/budget') return { status: 200, json: this.budgetState(me) }
    // Revenu du point par « Retour au budget », le pointeur est sur le lien de l'accueil, à la même place : le routeur le précharge.
    if (route === 'GET /me/today') return { status: 200, json: { ...AUJOURDHUI, day: TODAY } }
    if (route === 'GET /budget/advances') return { status: 200, json: { advances: [] } satisfies Answer<'/api/v1/budget/advances', 'get'> }
    if (route === 'GET /budget/operations') return { status: 200, json: { items: [], next_cursor: null } satisfies Answer<'/api/v1/budget/operations', 'get'> }
    if (route === `GET /budget/reviews/${REVIEWED}`) return { status: 200, json: this.seenReview(me) }
    if (route === 'GET /budget/leftovers/current') return { status: 200, json: this.current(me) }
    if (route === `POST /budget/reviews/${REVIEWED}/validations`) return this.validate(me, ifMatch)
    if (questionId !== undefined && request.method() === 'POST') return this.propose(me, questionId, ifMatch, body)
    if (proposalId !== undefined && request.method() === 'POST') return this.answerProposal(me, proposalId, body)
    return problem(404, 'introuvable')
  }

  /** Le bouton du bas : le point validé ouvre la question du reste, posée aux deux (la règle du foyer est « on demande »). */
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
      choice: null,
      by_rule: false,
      effective_month: null,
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

  /** « D'accord » ou « Non » de l'autre ; l'auteur ne répond pas à sa propre proposition. */
  private answerProposal(me: Person, id: string, body: Record<string, unknown>): Reply {
    const { proposal, question } = this
    if (this.closedProposalIds.has(id)) return problem(409, 'proposition_close')
    if (proposal === null || question === null || proposal.id !== id) return problem(404, 'introuvable')
    if (proposal.author === me) return problem(403, 'auteur_ne_repond_pas')
    this.proposal = null
    this.closedProposalIds.add(id)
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
      shares: question.shares.map((share) => ({ ...share, person: this.seen(share.person, me)! })),
      last_refusal: question.last_refusal && { ...question.last_refusal, by: this.seen(question.last_refusal.by, me)! },
    }
  }

  private current(me: Person): Schemas['ResteCourant'] {
    return { leftover: this.seenQuestion(me), rule: 'ask', rule_proposal: null, untaken_to_cushion: null }
  }

  /** Ce que la bulle dit d'abord : la proposition de l'autre, puis le point et la question à décider, puis le mois rangé. */
  private bubble(me: Person): BudgetState['bubble'] {
    const quiet = { amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null }
    if (this.proposal !== null && this.proposal.author !== me) return { ...quiet, situation: 'plan_change_to_answer' }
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
        person: { first_name: person.firstName, is_me: person === me },
        amount: euros(TRANSFERS[index]!),
        state: 'received',
        announced_at: null,
        announced_source: null,
        received: euros(TRANSFERS[index]!),
        received_on: '2026-11-30',
      }))
      .sort((first, second) => Number(second.person.is_me) - Number(first.person.is_me))
    const proposal = this.proposal
    return {
      today: TODAY,
      month: MONTH,
      days_left: 30,
      currency: 'EUR',
      setup: { state: 'posed', started: true, step: null, theme: null, tracking_from: '2026-10-01', transfers_from: '2026-11-01' },
      partner: { joined: true, first_name: other.firstName },
      my_share: { state: 'accepted', amount: transfers[0]!.amount },
      pending_for_me: {
        proposal:
          proposal !== null && proposal.author !== me
            ? { id: proposal.id, kind: 'leftover', author: { first_name: proposal.author.firstName, is_me: false }, created_at: `${TODAY}T08:05:00Z` }
            : null,
        advances_to_confirm: [],
      },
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
      next_transfers: [],
      transfers_focus: 'current',
      calendar: { state: 'open', prepared_on: '2026-11-29', next_prepare_on: '2026-12-29' },
      month_paid: true,
      advances: [],
      double_payments: [],
      posts: this.posts.map(({ id, label, planned }) => ({ charge_id: id, label, spent: euros(0), planned: euros(planned), over_by: null })),
      fixed: { passed: 0, total: 3, items: [] },
      to_sort: { count: 0, pending_at_bank: 0, household: 0, personal_mine: 0 },
      set_aside: setAside,
      leftover: {
        state: question?.state ?? 'none',
        amount: question?.amount ?? null,
        // Ce que la proposition ouverte répond, ou la réponse acceptée.
        choice: proposal?.choice ?? question?.choice ?? null,
        months: question?.months ?? [],
        proposer: question?.proposer ?? null,
        shares: question?.shares.map(({ person, amount }) => ({ person, amount })) ?? [],
        effective_month: question?.effective_month ?? null,
        rule: 'ask',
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

  private person(id: string) {
    const person = this.people.find((other) => other.id === id)
    if (person === undefined) throw new Error(`personne inconnue du monde du point : ${id}`)
    return person
  }
}
