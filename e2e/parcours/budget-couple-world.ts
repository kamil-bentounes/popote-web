import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import { describe, euros, householdOf, monthlyOf, problem, serveApi, settingsOf, type Answer, type Person, type Reply, type Schemas, type SeenRequest } from './budget-api.ts'
import { CATALOG } from './budget-world.ts'

/*
 * Le monde à deux (spec du monde Budget, § 12.1 et § 19, scénarios 13, 17 et 22) : le budget que Sam a posé, ses charges à deux et
 * celles de chacun, en novembre. L'API simulée tient le plan et le dernier budget accepté, la proposition qui attend l'autre, l'accord
 * de Léa et l'avance que Sam dit pour elle ; elle calcule ce que l'écran lit (B1, B2, la proposition) à partir de cet état : les parts
 * et les virements viennent d'elle. Le monde garde chaque requête reçue (`writesTo`).
 */

type BudgetState = Answer<'/api/v1/me/budget', 'get'>
type Charge = Schemas['Charge']
type Transfer = Schemas['Virement']
type Proposal = Schemas['Proposition']

const BANK_NAME = 'Banque d’essai'
const MONTH = '2026-11'
const NEXT_MONTH = '2026-12'
/** Le jour où l'API prépare les virements du mois suivant (§ 7) : ils ne changent plus, une proposition acceptée vaut pour le suivant. */
const PREPARE_DAY = 29
const READ_AT = '2026-11-19T20:00:00Z'
/** Ce que le compte joint a pour finir novembre, et ce qui y est gardé pour la copropriété. */
const TO_FINISH = 41_000
const KEPT = 8_000
/** Les revenus de Sam et de Léa : le partage « selon les revenus » leur donne 65 % et 35 %. */
const INCOMES = [260_000, 140_000] as const

type SeedCharge = Pick<Charge, 'code' | 'label' | 'theme' | 'nature'> & { cents: number; whose: 'shared' | 'sam' | 'lea' }

/** 1 063 € par mois à deux : 691 € pour Sam et 372 € pour Léa ; chacun a sa charge à lui. */
const CHARGES: readonly SeedCharge[] = [
  { code: 'rent', label: 'Loyer', theme: 1, nature: 'fixed', cents: 85_000, whose: 'shared' },
  { code: 'electricity', label: 'Électricité', theme: 1, nature: 'fixed', cents: 6_000, whose: 'shared' },
  { code: 'internet', label: 'Internet', theme: 1, nature: 'fixed', cents: 3_000, whose: 'shared' },
  { code: 'home_insurance', label: 'Assurance habitation', theme: 1, nature: 'fixed', cents: 2_300, whose: 'shared' },
  { code: 'groceries', label: 'Courses', theme: 4, nature: 'post', cents: 10_000, whose: 'shared' },
  { code: 'mobile_plan', label: 'Forfait mobile', theme: 5, nature: 'fixed', cents: 2_000, whose: 'sam' },
  { code: 'health_insurance', label: 'Mutuelle', theme: 6, nature: 'fixed', cents: 3_500, whose: 'lea' },
]
/** Ce que les courses ont coûté jusqu'ici en novembre. */
const GROCERIES_SPENT = 4_200

/** Un virement que l'API garde : son état avant l'accord de la place, qui le met « à confirmer » tant qu'il manque. */
interface HeldTransfer {
  id: string
  version: number
  person: Person
  month: string
  cents: number
  receivedOn: string | null
}

interface OpenProposal {
  id: string
  author: Person
  before: Charge
  after: Charge
  createdAt: string
}

/** Une charge telle que l'API l'écrit dans un changement proposé (`private.budget_charge_en_json`) : ses montants en centimes. */
const chargeJson = ({ amount, monthly, ...rest }: Charge) => ({ ...rest, amount_cents: amount.amount_cents, monthly_cents: monthly.amount_cents })

/** L'avance que l'un dit pour l'autre : rien ne change pour celui qui a payé tant qu'il ne l'a pas confirmée (§ 9). */
interface SaidAdvance {
  id: string
  version: number
  payer: Person
  saidBy: Person
  label: string
  chargeId: string
  cents: number
  confirmed: boolean
}

export interface CoupleStart {
  /** Le jour de novembre où l'API se croit. */
  day: number
  /** Léa a déjà dit « D'accord » au budget de Sam : leurs virements de novembre sont reçus le 2. Sinon, ils commencent en décembre. */
  leaAgreed: boolean
  /** Sam a versé son virement de décembre, reçu le 29. */
  samPaid?: boolean
}

export class CoupleWorld {
  private readonly requests: SeenRequest[] = []
  private readonly people: [Person, Person]
  private today: string
  private plan: Charge[]
  /** Le dernier budget accepté par les deux : les virements viennent de lui tant qu'une proposition attend. */
  private baseline: Charge[]
  private planVersion = 1
  private readonly agreed: Set<Person>
  private proposal: OpenProposal | null = null
  private lastAnswered: Proposal | null = null
  /** L'auteur a dit « Compris » au refus : sa bulle ne le dit plus. */
  private refusalRead = false
  private readonly transfers: HeldTransfer[] = []
  private readonly advances: SaidAdvance[] = []
  private readonly samPaid: boolean
  private readonly connectionId = randomUUID()

  constructor({ day, leaAgreed, samPaid = false }: CoupleStart) {
    this.people = [
      { id: randomUUID(), firstName: 'Sam', email: 'sam@exemple.fr', seatId: randomUUID() },
      { id: randomUUID(), firstName: 'Léa', email: 'lea@exemple.fr', seatId: randomUUID() },
    ]
    const [sam, lea] = this.people
    this.agreed = new Set(leaAgreed ? [sam, lea] : [sam])
    this.samPaid = samPaid
    this.today = this.dayOf(day)
    this.plan = CHARGES.map((seed) => this.chargeOf(seed))
    this.baseline = structuredClone(this.plan)
    if (leaAgreed) this.prepare(MONTH, '2026-11-02')
    if (day >= PREPARE_DAY) this.prepare(NEXT_MONTH, null)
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

  /** Le 29 arrive : l'API prépare les virements de décembre, depuis le dernier budget accepté. */
  prepareDecember() {
    this.today = this.dayOf(PREPARE_DAY)
    this.prepare(NEXT_MONTH, null)
  }

  /** Sam dit à Popote que Léa a payé les courses (le bloc d'argent de Popote n'est pas au contrat : l'avance arrive ici dite). */
  samSaysLeaPaidGroceries(cents: number) {
    const [sam, lea] = this.people
    const groceries = this.plan.find(({ code }) => code === 'groceries')!
    this.advances.push({ id: randomUUID(), version: 1, payer: lea, saidBy: sam, label: groceries.label, chargeId: groceries.id, cents, confirmed: false })
  }

  async connect(context: BrowserContext, personId: string) {
    await serveApi(context, this.requests, (request, path, body) => this.answer(this.person(personId), request, path, body))
  }

  private answer(me: Person, request: Request, path: string, body: Record<string, unknown>): Reply {
    const route = `${request.method()} ${path}`
    const [, chargeId] = /^\/budget\/charges\/([^/]+)$/.exec(path) ?? []
    const [, proposalId] = /^\/budget\/proposals\/([^/]+)\/answers$/.exec(path) ?? []
    const [, advanceId] = /^\/budget\/advances\/([^/]+)\/confirmations$/.exec(path) ?? []
    const [, acknowledgedId] = /^\/budget\/proposals\/([^/]+)\/acknowledgements$/.exec(path) ?? []

    if (route === 'GET /me') return { status: 200, json: describe(me, this.people) }
    if (route === 'GET /household') return { status: 200, json: householdOf(me, this.people) }
    if (route === 'GET /me/budget') return { status: 200, json: this.budgetState(me) }
    if (route === 'GET /budget/setup') return { status: 200, json: this.setup(me) }
    if (route === 'GET /budget/settings') return { status: 200, json: settingsOf(this.setup(me)) }
    if (route === 'GET /budget/catalog') return { status: 200, json: CATALOG }
    if (route === 'GET /budget/share-options') return { status: 200, json: this.shareOptions() }
    if (route === 'GET /budget/proposals/current') return { status: 200, json: this.currentProposal(me) }
    if (route === 'GET /budget/leftovers/current')
      return { status: 200, json: { leftover: null, rule: 'ask', rule_proposal: null, rule_refusal: null, untaken_to_cushion: null } satisfies Schemas['ResteCourant'] }
    if (route === 'GET /budget/bank-connections') return { status: 200, json: { items: [this.connection(me)] } }
    if (route === 'GET /budget/operations') return { status: 200, json: { items: [], next_cursor: null } satisfies Answer<'/api/v1/budget/operations', 'get'> }
    if (route === 'GET /budget/label-rules')
      return { status: 200, json: { items: [], next_cursor: null } satisfies Answer<'/api/v1/budget/label-rules', 'get'> }
    if (chargeId !== undefined && request.method() === 'PATCH') return this.changeCharge(me, chargeId, request, body)
    if (route === 'POST /budget/acceptances') return this.accept(me, body)
    if (proposalId !== undefined && request.method() === 'POST') return this.answerProposal(me, proposalId, body)
    if (acknowledgedId !== undefined && request.method() === 'POST') return this.acknowledgeRefusal(me, acknowledgedId)
    if (advanceId !== undefined && request.method() === 'POST') return this.confirmAdvance(me, advanceId)
    return problem(404, 'introuvable')
  }

  /**
   * Une charge corrigée, sur sa version (`If-Match`). Celle d'une personne change le plan et le budget accepté d'un coup : aucun
   * virement ne bouge. Une charge à deux change le plan seulement et devient une proposition à l'autre ; une seule attend à la fois.
   */
  private changeCharge(me: Person, id: string, request: Request, body: Record<string, unknown>): Reply {
    const charge = this.plan.find((one) => one.id === id)
    if (charge === undefined) return problem(404, 'introuvable')
    if (request.headers()['if-match'] !== `"v${charge.version}"`) return problem(412, 'version_perimee', { current: charge })
    const amount = body.amount as Schemas['Montant']
    const monthly = monthlyOf({ amount, period: charge.period })
    let proposalId: string | null = null
    if (charge.scope === 'shared') {
      if (this.proposal !== null) return problem(409, 'proposition_en_cours')
      const before = structuredClone(this.baseline.find((one) => one.id === id)!)
      const after = { ...charge, amount, monthly, version: charge.version + 1 }
      this.proposal = { id: randomUUID(), author: me, before, after, createdAt: `${this.today}T09:00:00Z` }
      proposalId = this.proposal.id
    } else {
      Object.assign(
        this.baseline.find((one) => one.id === id)!,
        { amount, monthly, version: charge.version + 1 },
      )
    }
    Object.assign(charge, { amount, monthly, version: charge.version + 1 })
    this.planVersion += 1
    return {
      status: 200,
      json: { ...charge, auto_accepted: false, proposal_id: proposalId } satisfies Answer<'/api/v1/budget/charges/{id}', 'patch'>,
    }
  }

  /** « D'accord » au budget posé, sur la version du plan lue : la part de la personne n'est plus « à confirmer ». */
  private accept(me: Person, body: Record<string, unknown>): Reply {
    if (body.plan_version !== this.planVersion) return problem(409, 'plan_perime', { draft: this.setup(me) })
    const already = this.agreed.has(me)
    this.agreed.add(me)
    return {
      status: already ? 200 : 201,
      json: { already_accepted: already, transfers_from: `${NEXT_MONTH}-01` } satisfies Answer<'/api/v1/budget/acceptances', 'post', 201>,
    }
  }

  /** Acceptée, la proposition devient le budget accepté ; refusée, le plan revient à lui. L'auteur ne répond pas à la sienne. */
  private answerProposal(me: Person, id: string, body: Record<string, unknown>): Reply {
    const proposal = this.proposal
    if (proposal === null || proposal.id !== id) return problem(409, 'proposition_close')
    if (proposal.author === me) return problem(403, 'auteur_ne_repond_pas')
    const accepted = body.answer === 'accept'
    if (accepted) {
      this.baseline = structuredClone(this.plan)
    } else {
      for (const charge of this.plan) {
        const kept = this.baseline.find((one) => one.id === charge.id)!
        if (kept.amount.amount_cents !== charge.amount.amount_cents) Object.assign(charge, { amount: kept.amount, monthly: kept.monthly, version: charge.version + 1 })
      }
      this.planVersion += 1
    }
    this.lastAnswered = { ...this.proposalOf(proposal, me), state: accepted ? 'accepted' : 'refused', answered_at: `${this.today}T10:00:00Z` }
    this.refusalRead = false
    this.proposal = null
    return {
      status: 201,
      json: { state: accepted ? 'accepted' : 'refused' } satisfies Answer<'/api/v1/budget/proposals/{proposition_id}/answers', 'post', 201>,
    }
  }

  /** L'auteur lit le refus de sa proposition, une fois : rejoué, l'API rend `200`. */
  private acknowledgeRefusal(me: Person, id: string): Reply {
    const refused = this.lastAnswered
    if (refused === null || refused.id !== id || refused.state !== 'refused') return problem(409, 'proposition_pas_refusee')
    if (refused.author_seat_id !== me.seatId) return problem(403, 'seul_l_auteur_lit_le_refus')
    const already = this.refusalRead
    this.refusalRead = true
    return { status: already ? 200 : 201, json: { state: 'refused' } satisfies Answer<'/api/v1/budget/proposals/{proposition_id}/acknowledgements', 'post', 201> }
  }

  /** Seul celui qui a payé confirme l'avance dite pour lui ; confirmée, elle sort de son prochain virement. */
  private confirmAdvance(me: Person, id: string): Reply {
    const advance = this.advances.find((one) => one.id === id)
    if (advance === undefined) return problem(404, 'introuvable')
    if (advance.payer !== me) return problem(403, 'pas_le_payeur')
    const outcome = advance.confirmed ? 'already_done' : 'done'
    if (!advance.confirmed) Object.assign(advance, { confirmed: true, version: advance.version + 1 })
    return {
      status: outcome === 'done' ? 201 : 200,
      json: { outcome, advance: this.advanceOf(advance, me) } satisfies Answer<'/api/v1/budget/advances/{avance_id}/confirmations', 'post', 201>,
    }
  }

  private dayOf(day: number) {
    return `${MONTH}-${String(day).padStart(2, '0')}`
  }

  private person(id: string) {
    const person = this.people.find((other) => other.id === id)
    if (person === undefined) throw new Error(`personne inconnue du monde à deux : ${id}`)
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
      monthly: euros(cents),
      period: 'month',
      due_month: null,
      version: 1,
    }
  }

  private sharedTotal(charges: readonly Charge[]) {
    return charges.filter(({ scope }) => scope === 'shared').reduce((total, { amount }) => total + amount.amount_cents, 0)
  }

  /** Les parts selon les revenus, chacune arrondie à l'euro : 691 € et 372 € sur 1 063 €. */
  private sharesOf(charges: readonly Charge[]): [number, number] {
    const total = this.sharedTotal(charges)
    const earned = INCOMES[0] + INCOMES[1]
    const share = (income: number) => Math.round((total * income) / earned / 100) * 100
    return [share(INCOMES[0]), share(INCOMES[1])]
  }

  /** Les virements d'un mois, depuis le dernier budget accepté : ils ne changent plus ensuite. */
  private prepare(month: string, receivedOn: string | null) {
    const shares = this.sharesOf(this.baseline)
    this.people.forEach((person, index) => {
      const paid = receivedOn ?? (index === 0 && this.samPaid ? `${MONTH}-${PREPARE_DAY}` : null)
      this.transfers.push({ id: randomUUID(), version: 1, person, month, cents: shares[index]!, receivedOn: paid })
    })
  }

  /** Ce qu'une avance confirmée retire du virement de décembre de celui qui a payé. */
  private advancedBy(person: Person) {
    return this.advances.filter(({ payer, confirmed }) => payer === person && confirmed).reduce((total, { cents }) => total + cents, 0)
  }

  private seen(person: Person, me: Person): Schemas['PersonneNommee'] {
    return { first_name: person.firstName, is_me: person === me }
  }

  private payerOf(person: Person, me: Person): Schemas['PersonneDuVirement'] {
    return { ...this.seen(person, me), color_slot: this.people.indexOf(person) + 1 }
  }

  /** Un virement vu par `me` : « à confirmer » tant que sa place n'a pas dit « D'accord ». */
  private transferOf(held: HeldTransfer, me: Person): Transfer {
    const cents = held.cents - (held.month === NEXT_MONTH ? this.advancedBy(held.person) : 0)
    const state = held.receivedOn !== null ? 'received' : this.agreed.has(held.person) ? 'to_pay' : 'to_confirm'
    return {
      id: held.id,
      version: held.version,
      forecast: false,
      calendar: held.month === MONTH ? 'open' : 'prepared',
      month: held.month,
      person: this.payerOf(held.person, me),
      seat_id: held.person.seatId,
      amount: euros(cents),
      state,
      tied_credits: [],
      announced_at: null,
      announced_source: null,
      received: euros(held.receivedOn === null ? 0 : cents),
      received_on: held.receivedOn,
      reminded_today: false,
      shortfalls: [],
    }
  }

  /** Avant le 29, ceux de décembre ne sont qu'une prévision, depuis le dernier budget accepté. */
  private forecastOf(me: Person): Transfer[] {
    const shares = this.sharesOf(this.baseline)
    return this.people.map((person, index) => ({
      id: null,
      version: null,
      forecast: true,
      calendar: 'forecast',
      month: NEXT_MONTH,
      person: this.payerOf(person, me),
      seat_id: person.seatId,
      amount: euros(shares[index]!),
      state: this.agreed.has(person) ? 'to_pay' : 'to_confirm',
      tied_credits: [],
      announced_at: null,
      announced_source: null,
      received: euros(0),
      received_on: null,
      reminded_today: false,
      shortfalls: [],
    }))
  }

  private ofMonth(month: string, me: Person): Transfer[] {
    return this.transfers
      .filter((held) => held.month === month)
      .map((held) => this.transferOf(held, me))
      .sort((first, second) => Number(second.person.is_me) - Number(first.person.is_me))
  }

  /** Le premier mois dont les virements ne sont pas encore préparés : celui d'où une proposition acceptée partirait. */
  private effectiveMonth() {
    return this.transfers.some(({ month }) => month === NEXT_MONTH) ? '2027-01-01' : `${NEXT_MONTH}-01`
  }

  private proposalOf(proposal: OpenProposal, me: Person): Proposal {
    const virements = (shares: [number, number]) => this.people.map(({ seatId }, index) => ({ seat_id: seatId, amount: euros(shares[index]!) }))
    return {
      id: proposal.id,
      kind: 'plan',
      state: 'open',
      author_name: proposal.author.firstName,
      author_seat_id: proposal.author.seatId,
      i_am_author: proposal.author === me,
      changes: [{ type: 'charge_changed', charge_id: proposal.after.id, before: chargeJson(proposal.before), after: chargeJson(proposal.after) }],
      current_transfers: virements(this.sharesOf(this.baseline)),
      new_transfers: virements(this.sharesOf(this.plan)),
      new_shortfalls: [],
      effective_month: this.effectiveMonth(),
      created_at: proposal.createdAt,
      answered_at: null,
      answer_seen_at: null,
    }
  }

  private currentProposal(me: Person): Schemas['PropositionCourante'] {
    const last = this.lastAnswered && { ...this.lastAnswered, i_am_author: this.lastAnswered.author_seat_id === me.seatId }
    return { proposal: this.proposal && this.proposalOf(this.proposal, me), last_answered: last }
  }

  private advanceOf(advance: SaidAdvance, me: Person): Schemas['Avance'] {
    return {
      id: advance.id,
      version: advance.version,
      state: advance.confirmed ? 'confirmed' : 'pending_confirmation',
      mode: 'deduct',
      payer: this.seen(advance.payer, me),
      said_by: this.seen(advance.saidBy, me),
      lines: [{ kind: 'post', charge_id: advance.chargeId, label: advance.label, amount: euros(advance.cents) }],
      total: euros(advance.cents),
      incurred_on: this.today,
      counted_month: MONTH,
      deduct_month: NEXT_MONTH,
      recurring: false,
      double_payment: false,
      cancelled_at: null,
    }
  }

  /** Ce que la bulle dit d'abord (§ 6) : la part à confirmer, la proposition de l'autre, le refus de la mienne, puis le virement du mois montré. */
  private bubble(me: Person, shown: readonly Transfer[]): BudgetState['bubble'] {
    const quiet = { amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null, proposal_id: null }
    if (!this.agreed.has(me)) return { ...quiet, situation: 'share_to_confirm' }
    if (this.proposal !== null && this.proposal.author !== me) return { ...quiet, situation: 'plan_change_to_answer' }
    const refused = this.lastAnswered
    if (this.proposal === null && refused?.state === 'refused' && refused.author_seat_id === me.seatId && !this.refusalRead)
      return { ...quiet, situation: 'proposal_refused', proposal_id: refused.id }
    const mine = shown.find(({ person }) => person.is_me)
    const partner = shown.find(({ person }) => !person.is_me)
    if (mine?.state === 'to_pay') return { ...quiet, situation: 'transfer_due', amount: mine.amount, month: mine.month, since: 'prepared' }
    // Comme l'API : un virement « à confirmer » n'attend rien de l'autre, aucun rappel ne part pour lui.
    if (mine?.state === 'received' && partner !== undefined && ['to_pay', 'late', 'announced', 'partly_received'].includes(partner.state))
      return { ...quiet, situation: 'transfer_received_other_pending', amount: mine.amount, month: mine.month }
    return { ...quiet, situation: 'all_sorted' }
  }

  /** L'état du Budget (B1) vu par `me` : son virement d'abord, les mêmes postes et le même solde pour les deux. */
  private budgetState(me: Person): BudgetState {
    const other = me === this.people[0] ? this.people[1] : this.people[0]
    const prepared = this.transfers.some(({ month }) => month === NEXT_MONTH)
    const current = this.ofMonth(MONTH, me)
    const next = prepared ? this.ofMonth(NEXT_MONTH, me) : this.forecastOf(me)
    const shown = prepared ? next : current
    const daysLeft = 30 - Number(this.today.slice(-2))
    const groceries = this.plan.find(({ code }) => code === 'groceries')!
    const fixed = this.plan.filter(({ scope, nature }) => scope === 'shared' && nature === 'fixed')
    const share = this.sharesOf(this.baseline)[this.people.indexOf(me)]!
    const cards = this.people
      .filter((person) => this.advancedBy(person) > 0)
      .map((person) => ({
        person: this.seen(person, me),
        advanced: euros(this.advancedBy(person)),
        next_month: NEXT_MONTH,
        next_transfer: next.find((transfer) => transfer.person.first_name === person.firstName)!.amount,
      }))
    return {
      today: this.today,
      month: MONTH,
      days_left: daysLeft,
      currency: 'EUR',
      setup: {
        state: 'posed',
        started: true,
        step: null,
        theme: null,
        tracking_from: `${MONTH}-01`,
        transfers_from: current.length > 0 ? `${MONTH}-01` : `${NEXT_MONTH}-01`,
      },
      partner: { joined: true, first_name: other.firstName },
      my_share: { state: this.agreed.has(me) ? 'accepted' : 'to_confirm', amount: euros(share) },
      pending_for_me: {
        proposal:
          this.proposal !== null && this.proposal.author !== me
            ? { id: this.proposal.id, kind: 'plan', author: this.seen(this.proposal.author, me), created_at: this.proposal.createdAt }
            : null,
        advances_to_confirm: this.advances
          .filter(({ payer, confirmed }) => payer === me && !confirmed)
          .map(({ id, version, saidBy, chargeId, label, cents }) => ({
            id,
            version,
            said_by: this.seen(saidBy, me),
            lines: [{ kind: 'post' as const, charge_id: chargeId, label, amount: euros(cents) }],
            total: euros(cents),
            incurred_on: this.today,
            mode: 'deduct' as const,
          })),
      },
      bubble: this.bubble(me, shown),
      to_finish: {
        mode: 'finish',
        state: 'ok',
        note: null,
        starts_on: null,
        amount: euros(TO_FINISH),
        per_day: euros(Math.floor(TO_FINISH / Math.max(1, daysLeft))),
        balance: euros(TO_FINISH + KEPT),
        balance_kind: 'closingBooked',
        pending_debit: euros(0),
        reserved: { total: euros(KEPT), items: [{ charge_id: randomUUID(), label: 'Copropriété', due_month: '2027-01', amount: euros(KEPT) }] },
        cushion: euros(0),
        shortfalls: [],
        partial: false,
        read_at: READ_AT,
        read_state: 'fresh',
      },
      transfers: current,
      late_transfers: [],
      next_transfers: next,
      transfers_focus: prepared ? 'next' : 'current',
      calendar: {
        state: 'open',
        prepared_on: prepared ? `${MONTH}-${PREPARE_DAY}` : null,
        next_prepare_on: `${prepared ? NEXT_MONTH : MONTH}-${PREPARE_DAY}`,
      },
      month_paid: current.length > 0 && current.every(({ state }) => state === 'received'),
      advances: cards,
      double_payments: [],
      posts: [{ charge_id: groceries.id, label: groceries.label, spent: euros(GROCERIES_SPENT), planned: groceries.amount, over_by: null, due_month: null }],
      fixed: { passed: fixed.length, total: fixed.length, items: [] },
      to_sort: { count: 0, pending_at_bank: 0, household: 0, personal_mine: 0 },
      set_aside: { total: euros(KEPT), leftover_to_decide: euros(0), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
      leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposed_choice: null, proposed_always: null, proposer: null, effective_month: null, rule: 'ask' },
      personal: { any_connected: false, mine: { connected: false, to_sort: 0, read_state: 'none' }, partner: { connected: false } },
      review: { month: '2026-10', state: 'not_due', defaulted: false, reason: 'review', figures_read_at: null },
      bank: {
        state: 'connected',
        bank_name: BANK_NAME,
        granted_by: this.seen(this.people[0], me),
        valid_until: '2027-05-12T20:00:00Z',
        access_days_left: 174,
        can_take_over: false,
        unreachable_since: null,
        consents: [],
      },
      tile: this.agreed.has(me) ? { state: 'remaining', remaining_cents: TO_FINISH, month: MONTH } : { state: 'share_to_confirm', reason: 'share' },
    }
  }

  /** Le plan (B2), que lisent les réglages : tel qu'il est, une proposition ouverte comprise. */
  private setup(me: Person): Schemas['Setup'] {
    const places = this.people.map((person, index) => ({
      id: person.seatId,
      slot: index + 1,
      display_name: person.firstName,
      is_me: person === me,
      linked: true,
      color_slot: index + 1,
      income: euros(INCOMES[index]!),
      income_confirmed: this.agreed.has(person),
      // Comme l'API : son propre revenu ; celui de Léa pour Sam, qui a posé le budget, tant qu'elle ne l'a pas confirmé.
      income_editable: person === me || (me === this.people[0] && !this.agreed.has(person)),
      share_accepted: this.agreed.has(person),
    }))
    const own = (seatId: string) =>
      this.plan.filter(({ owner_seat_id }) => owner_seat_id === seatId).reduce((total, { amount }) => total + amount.amount_cents, 0)
    return {
      state: 'posed',
      plan_version: this.planVersion,
      step: 'share',
      theme: null,
      month: MONTH,
      share_rule: 'income',
      charges: structuredClone(this.plan),
      places,
      forgotten: [],
      totals: { shared: euros(this.sharedTotal(this.plan)), seats: places.map(({ id }) => ({ seat_id: id, own: euros(own(id)) })) },
    }
  }

  /** Les parts de chaque règle de partage (B4) sur les charges à deux du plan : selon les revenus, ou moitié-moitié. */
  private shareOptions(): Answer<'/api/v1/budget/share-options', 'get'> {
    const total = this.sharedTotal(this.plan)
    const rule = (name: 'income' | 'half', parts: [number, number]): Schemas['RegleDePartage'] => ({
      rule: name,
      available: true,
      sum: euros(parts[0] + parts[1]),
      parts: parts.map((cents, index) => ({
        seat_id: this.people[index]!.seatId,
        slot: index + 1,
        share: euros(cents),
        effort_percent: Math.round((cents / INCOMES[index]!) * 100),
      })),
    })
    return { total: euros(total), custom_bps: null, rules: [rule('income', this.sharesOf(this.plan)), rule('half', [total / 2, total / 2])] }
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
      owner: this.seen(this.people[0], me),
      accounts: [{ id: randomUUID(), last4: '4821', kind: 'CACC', chosen: true }],
    }
  }
}
