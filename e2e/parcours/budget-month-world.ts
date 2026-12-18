import { randomUUID } from 'node:crypto'
import type { BrowserContext, Request } from '@playwright/test'
import { QUIET_POPOTE } from '../aides/popote.ts'
import { describe, euros, householdOf, problem, serveApi, settingsOf, type Answer, type Person, type Reply, type Schemas, type SeenRequest } from './budget-api.ts'
import { CATALOG } from './budget-world.ts'

/*
 * Le monde du mois (spec du monde Budget, § 19, scénarios 9 à 15, 18, 19, 21, 23, 25, 26, 28 à 31 et 37 à 39) : le budget de Sam et Léa est
 * posé, le compte joint branché par Sam (ou aucune banque), parfois son compte perso, et novembre est ouvert. L'API simulée calcule ce
 * que l'écran lit (B1, les opérations, les virements, les avances, « Mon compte », les questions du perso, l'avance dite à Popote) à
 * partir de son état, comme la vraie : l'écran n'en sait que ce qu'elle rend. Le monde garde chaque requête reçue (`writesTo`).
 */

type BudgetState = Answer<'/api/v1/me/budget', 'get'>
type Transfer = Schemas['Virement']
/** Un virement que l'API garde : il a son identifiant et sa version. */
type HeldTransfer = Transfer & { id: string; version: number }
type Operation = Schemas['Operation']
type Label = Schemas['Etiquette']
type Choice = Schemas['EtiquettePossible']
type Thread = Schemas['Thread']
type MoneySegment = Schemas['MoneyContent']['summary'][number]

const BANK_NAME = 'Banque d’essai'
const MONTH = '2026-11'
const NEXT_MONTH = '2026-12'
/** Le jour où l'API prépare les virements du mois suivant (§ 7). */
const PREPARE_DAY = 29
/** La dernière lecture réussie de la banque, la veille au soir. */
const LAST_READ_AT = '2026-11-12T20:00:00Z'
/** Ce que le compte joint a pour finir novembre avant les dépenses des postes : chaque opération validée l'entame. */
const TO_FINISH_BEFORE_SPENDING = 102_000
/** Ce qui est gardé sur le compte joint pour la copropriété. */
const KEPT = 8_000
/** Les parts de Sam et de Léa : leurs virements de chaque mois, avant les avances. */
const SHARES = [69_100, 37_200] as const
/** Le jour où Sam a dit sa dépense ou son avance. */
const ADVANCED_ON = '2026-11-12'
/** Une étiquette sans charge ni place : « Pas prévu », « Autre », « Pour le foyer »… */
const NO_TARGET = { charge_id: null, charge_label: null, seat_id: null, seat_name: null }

/** Ce que Sam dit à Popote au critère 11 : trois charges fixes à deux, payées de son compte, que le monde doit avoir (`fixed`). */
export const THREE_CHARGES_SENTENCE = 'J’ai payé de mon compte l’électricité 60, internet 30 et l’assurance habitation 25'
const THREE_CHARGES = [
  { label: 'Électricité', cents: 6_000 },
  { label: 'Internet', cents: 3_000 },
  { label: 'Assurance habitation', cents: 2_500 },
] as const
const NOT_UNDERSTOOD: MoneySegment[] = [{ t: 'txt', v: 'Je n’ai pas compris.' }]

/** Une somme écrite comme les gabarits de l'API : « 60 € », « 102,40 € », « 1 062,40 € ». */
const written = (cents: number) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100)

// Le fil est daté de l'heure du navigateur, non de celle du monde : le front ne reprend que le fil qui a servi le jour même.
const summaryOf = (thread: Thread): Schemas['ThreadSummary'] => ({
  id: thread.id,
  expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  has_pending_block: thread.pending_block !== null,
  last_activity_at: new Date().toISOString(),
})

interface Post {
  id: string
  label: string
  theme: number
  planned: number
  spent: number
}

/** Une charge « à moi » de Sam, rangée dans un thème du catalogue : ce que son perso prévoit chaque mois. */
export interface PersonalPost {
  label: string
  theme: number
  planned: number
}

/** Une charge fixe à deux : ce qu'une avance paie, et où se range le prélèvement qui la règle. */
interface Fixed {
  id: string
  label: string
  theme: number
  cents: number
}

/** Une dépense à la main (sur un poste) ou une avance (sur une charge fixe), que Sam a payée de son compte. */
export interface SeedAdvance {
  kind: Schemas['AvanceDuMois']['kind']
  /** Le poste de la dépense, ou la charge fixe de l'avance. */
  label: string
  cents: number
}

/** Une ligne d'une avance : le poste ou la charge fixe qu'elle paie, et combien. */
interface AdvanceLine {
  chargeId: string
  label: string
  nature: Schemas['Charge']['nature']
  cents: number
}

/** Ce que l'API garde d'une avance : annulée, elle ne retire plus rien du virement et ne compte plus dans son poste. */
interface HeldAdvance {
  kind: SeedAdvance['kind']
  lines: AdvanceLine[]
  incurredOn: string
  id: string
  version: number
  cancelled: boolean
}

const totalOf = ({ lines }: HeldAdvance) => lines.reduce((total, { cents }) => total + cents, 0)

/** Une opération du compte joint encore à ranger, avec l'étiquette que Popote a trouvée (`null` : elle ne devine pas). */
export interface SeedOperation {
  bankLabel: string
  cents: number
  post: string | null
  /** Un débit, par défaut ; un crédit se range sur le virement d'une place. */
  direction?: Operation['direction']
  /** Ce qu'une correction lui fait retenir : le libellé reconnu, comme l'API le tire de celui de la banque. */
  pattern?: string
  /** Le prélèvement d'une charge que Sam a déjà avancée ce mois-ci : « Payée deux fois ? ». */
  alreadyAdvanced?: boolean
  /** Au perso : Popote demande « C'était pour le foyer ? », avec la charge du foyer que le libellé évoque (`null` : à choisir). */
  forHousehold?: string | null
  /** Au perso : Popote l'a rangée « Pas prévu ». */
  unplanned?: boolean
  /** Au perso : la pastille du catalogue de l'enseigne que le libellé désigne, ce que « Je l'ajoute à tes charges ? » propose. */
  brand?: string
  /** Au perso : un débit du montant du virement de Sam, sans crédit qui le confirme : « C'est ton virement vers le compte joint ? ». */
  transferToJoint?: boolean
}

/**
 * Le compte perso de Sam (§ 8.1), branché sur la banque d'essai : ses charges « à moi », ce qu'il y a validé en novembre et ce qui
 * reste à ranger, chaque `post` désignant une de ses charges. Léa n'en a pas.
 */
export interface SeedPersonal {
  posts: PersonalPost[]
  validated?: SeedOperation[]
  toSort?: SeedOperation[]
}

export interface MonthStart {
  /** Le jour de novembre où l'API se croit. */
  day: number
  toSort?: SeedOperation[]
  /** Les opérations du joint déjà validées en novembre, déjà comptées dans leur poste. */
  validated?: SeedOperation[]
  /** La banque du compte joint : lue la veille au soir (par défaut), qui ne répond plus depuis, ou jamais branchée. */
  bank?: 'read' | 'down' | 'none'
  /** Les opérations que la banque montre encore en attente, pas encore à ranger. */
  pendingAtBank?: number
  advances?: SeedAdvance[]
  personal?: SeedPersonal
  /** Les charges fixes à deux du Logement, en plus de l'électricité (60 €). */
  fixed?: Pick<Fixed, 'label' | 'cents'>[]
}

/** La pastille du catalogue de ce code, avec son thème. */
function pastilleOf(code: string) {
  for (const { number, pastilles } of CATALOG.themes) {
    const pastille = pastilles.find((one) => one.code === code)
    if (pastille !== undefined) return { ...pastille, theme: number }
  }
  throw new Error(`pastille inconnue : ${code}`)
}

export class MonthWorld {
  private readonly requests: SeenRequest[] = []
  private readonly people: [Person, Person]
  private today: string
  private bank: NonNullable<MonthStart['bank']>
  private readonly pendingAtBank: number
  private readonly connectionId = randomUUID()
  private readonly reservedId = randomUUID()
  private readonly posts: Post[]
  private readonly personalPosts: (PersonalPost & { id: string })[]
  /** L'accès du compte perso de Sam : ce qu'un renouvellement désigne. */
  readonly personalConnectionId = randomUUID()
  private readonly personalAccountId = randomUUID()
  /** Sam a branché son compte perso. */
  private personalConnected: boolean
  private readonly fixed: Fixed[]
  private readonly advances: HeldAdvance[]
  private readonly operations: Operation[]
  /** Ce qu'une correction de l'opération fait retenir, par identifiant. */
  private readonly patterns = new Map<string, string>()
  /** L'avance que le prélèvement paie une deuxième fois, par identifiant de l'opération, tant que Sam n'a pas répondu. */
  private readonly doubles = new Map<string, HeldAdvance>()
  /** Le nom de la charge du foyer que « C'était pour le foyer ? » propose, par identifiant de l'opération (`null` : à choisir). */
  private readonly evoked = new Map<string, string | null>()
  /** La pastille de l'enseigne reconnue, par identifiant de l'opération. */
  private readonly brands = new Map<string, ReturnType<typeof pastilleOf>>()
  private readonly suggestions: Schemas['Suggestion'][] = []
  private readonly transfers: HeldTransfer[]
  /** Le jour du dernier « Lui rappeler », par virement : un seul par jour. */
  private readonly remindedOn = new Map<string, string>()
  /** Les virements que la prochaine lecture de la banque trouvera, avec leur jour. */
  private readonly arriving = new Map<string, string>()
  /** Léa a quitté le foyer : le budget attend qu'ils soient de nouveau deux. */
  private paused = false
  private readonly threads: Thread[] = []

  constructor({ day, toSort = [], validated = [], bank = 'read', pendingAtBank = 0, advances = [], personal, fixed = [] }: MonthStart) {
    this.people = [
      { id: randomUUID(), firstName: 'Sam', email: 'sam@exemple.fr', seatId: randomUUID() },
      { id: randomUUID(), firstName: 'Léa', email: 'lea@exemple.fr', seatId: randomUUID() },
    ]
    this.today = `${MONTH}-${String(day).padStart(2, '0')}`
    this.bank = bank
    this.pendingAtBank = pendingAtBank
    this.posts = [
      { id: randomUUID(), label: 'Courses', theme: 4, planned: 50_000, spent: 32_500 },
      { id: randomUUID(), label: 'Restaurants', theme: 4, planned: 20_000, spent: 11_800 },
      { id: randomUUID(), label: 'Sorties et culture', theme: 6, planned: 10_000, spent: 8_500 },
      { id: randomUUID(), label: 'Fast-food à emporter', theme: 4, planned: 8_000, spent: 5_300 },
    ]
    this.fixed = [{ label: 'Électricité', cents: 6_000 }, ...fixed].map((charge) => ({ ...charge, id: randomUUID(), theme: 1 }))
    this.advances = advances.map((seed) => {
      const { id: chargeId, label } = this.chargeOf(seed)
      const line: AdvanceLine = { chargeId, label, nature: seed.kind === 'expense' ? 'post' : 'fixed', cents: seed.cents }
      return { kind: seed.kind, lines: [line], incurredOn: ADVANCED_ON, id: randomUUID(), version: 1, cancelled: false }
    })
    this.personalConnected = personal !== undefined
    this.personalPosts = (personal?.posts ?? []).map((post) => ({ ...post, id: randomUUID() }))
    this.operations = [
      ...toSort.map((seed) => this.operationOf(seed)),
      ...validated.map((seed) => this.operationOf(seed, 'household', 'validated')),
      ...(personal?.toSort ?? []).map((seed) => this.operationOf(seed, 'personal')),
      ...(personal?.validated ?? []).map((seed) => this.operationOf(seed, 'personal', 'validated')),
    ]
    // Les virements de novembre sont reçus le 2 (sans banque, rien n'est reçu) ; dès le 29, ceux de décembre sont préparés, à verser.
    this.transfers = this.people.flatMap((person, index) => [
      this.transferOf(person, MONTH, SHARES[index], bank === 'none' ? null : '2026-11-02'),
      ...(day >= PREPARE_DAY ? [this.transferOf(person, NEXT_MONTH, SHARES[index], null)] : []),
    ])
  }

  get sam() {
    return this.people[0].id
  }

  get lea() {
    return this.people[1].id
  }

  /** La place de `firstName` : ce qu'une étiquette de virement désigne. */
  seatOf(firstName: string) {
    return this.people.find((person) => person.firstName === firstName)?.seatId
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

  /**
   * Le 30, la banque du perso de Sam montre un débit du montant exact de son virement de décembre : l'API, sûre du rapprochement,
   * l'annonce d'elle-même (`personal_auto`).
   */
  transferLeavesPersonal() {
    const transfer = this.transfers.find(({ person, month }) => person.first_name === 'Sam' && month === NEXT_MONTH)
    if (transfer === undefined || !this.personalConnected) throw new Error('ni virement de décembre ni compte perso pour Sam')
    this.announce(transfer, 'personal_auto')
  }

  /** Léa quitte le foyer : comme le départ de popote-api (0203), le plan passe en pause et ses virements sont effacés. */
  leaLeaves() {
    this.paused = true
    const lea = this.people[1]
    this.transfers.splice(0, this.transfers.length, ...this.transfers.filter(({ person }) => person.first_name !== lea.firstName))
  }

  async connect(context: BrowserContext, personId: string) {
    // Les fils sont ceux du monde : la liste au repos les cacherait.
    const { '/api/v1/threads': _threads, ...quiet } = QUIET_POPOTE
    await serveApi(context, this.requests, (request, path, body) => this.answer(this.person(personId), request, path, body), quiet)
  }

  private answer(me: Person, request: Request, path: string, body: Record<string, unknown>): Reply {
    const route = `${request.method()} ${path}`
    const query = new URL(request.url()).searchParams
    const [, transferId, action] = /^\/budget\/transfers\/([^/]+)\/(declarations|reminders)$/.exec(path) ?? []
    const [, operationId] = /^\/budget\/operations\/([^/]+)$/.exec(path) ?? []
    const [, linkedId] = /^\/budget\/operations\/([^/]+)\/transfer-link-answers$/.exec(path) ?? []
    const [, connectionId] = /^\/budget\/bank-connections\/([^/]+)$/.exec(path) ?? []
    const [, advanceId] = /^\/budget\/advances\/([^/]+)\/cancellations$/.exec(path) ?? []
    const [, seatId] = /^\/budget\/personal-accounts\/([^/]+)\/overview$/.exec(path) ?? []
    const [, answeredId, household] = /^\/budget\/operations\/([^/]+)\/household-(answers|advances)$/.exec(path) ?? []
    const [, suggestionId, decision] = /^\/budget\/personal-charge-suggestions\/([^/]+)\/(validations|dismissals)$/.exec(path) ?? []
    const [, threadId] = /^\/threads\/([^/]+)/.exec(path) ?? []
    const [, blockId] = /^\/threads\/[^/]+\/blocks\/([^/]+)\/validations$/.exec(path) ?? []

    if (route === 'GET /me') return { status: 200, json: describe(me, this.people) }
    if (route === 'GET /household') return { status: 200, json: householdOf(me, this.people) }
    if (route === 'GET /threads')
      return { status: 200, json: { items: this.threads.map(summaryOf), next_cursor: null } satisfies Schemas['Page_ThreadSummary_'] }
    if (route === 'POST /threads') return this.openThread()
    if (threadId !== undefined) {
      const thread = this.threads.find(({ id }) => id === threadId)
      if (thread === undefined) return problem(404, 'fil_introuvable')
      if (route === `GET /threads/${threadId}`) return { status: 200, json: thread }
      if (route === `POST /threads/${threadId}/messages`) return this.playTurn(me, thread, body)
      if (route === `POST /threads/${threadId}/blocks/${blockId}/validations`) return this.validateAdvance(me, thread, blockId!, body)
    }
    if (route === 'GET /me/budget') return { status: 200, json: this.budgetState(me) }
    if (route === 'GET /budget/advances')
      return { status: 200, json: { advances: this.advancesOfMonth(me) } satisfies Answer<'/api/v1/budget/advances', 'get'> }
    if (route === 'GET /budget/bank-connections') return { status: 200, json: { items: this.connections(me) } }
    if (connectionId !== undefined && request.method() === 'DELETE') return this.disconnect(me, connectionId, request)
    if (route === 'GET /budget/setup') return { status: 200, json: this.setup(me) }
    if (route === 'GET /budget/settings') return { status: 200, json: settingsOf(this.setup(me)) }
    if (route === 'GET /budget/catalog') return { status: 200, json: CATALOG }
    // Les réglages : ni proposition, ni reste à décider, ni règle apprise dans ce mois.
    if (route === 'GET /budget/share-options') return { status: 200, json: this.shareOptions() }
    if (route === 'GET /budget/proposals/current')
      return { status: 200, json: { proposal: null, last_answered: null } satisfies Answer<'/api/v1/budget/proposals/current', 'get'> }
    if (route === 'GET /budget/leftovers/current')
      return {
        status: 200,
        json: { leftover: null, rule: 'ask', rule_proposal: null, rule_refusal: null, untaken_to_cushion: null } satisfies Answer<'/api/v1/budget/leftovers/current', 'get'>,
      }
    if (route === 'GET /budget/label-rules')
      return { status: 200, json: { items: [], next_cursor: null } satisfies Answer<'/api/v1/budget/label-rules', 'get'> }
    if (seatId !== undefined && request.method() === 'GET') return this.personalOverview(me, seatId)
    // Comme l'API : sans `scope`, le joint et le perso des deux, celui de l'autre en lecture seule.
    if (route === 'GET /budget/operations') {
      const items = this.operations
        .filter(
          (operation) =>
            operation.status === query.get('status') &&
            (query.get('scope') === null || operation.scope === query.get('scope')) &&
            (query.get('month') === null || operation.counted_month === query.get('month')),
        )
        .map((operation) => this.operationFor(me, operation))
      return { status: 200, json: { items, next_cursor: null } satisfies Answer<'/api/v1/budget/operations', 'get'> }
    }
    if (route === 'GET /budget/label-choices') {
      const operation = this.operations.find(({ id }) => id === query.get('operation_id'))
      if (operation === undefined) return problem(404, 'operation_introuvable')
      if (!this.sortedBy(me, operation)) return problem(403, 'compte_d_un_autre')
      return { status: 200, json: { choices: this.choices(operation) } satisfies Answer<'/api/v1/budget/label-choices', 'get'> }
    }
    if (operationId !== undefined && request.method() === 'PATCH' && 'double_payment' in body) return this.answerDouble(me, operationId, request, body)
    if (operationId !== undefined && request.method() === 'PATCH') return this.relabel(me, operationId, request, body)
    if (advanceId !== undefined && request.method() === 'POST') return this.cancel(me, advanceId)
    if (linkedId !== undefined && request.method() === 'POST') return this.answerTransferLink(me, linkedId, body)
    if (household === 'answers' && request.method() === 'POST') return this.answerForHousehold(me, answeredId, body)
    if (household === 'advances' && request.method() === 'POST') return this.advanceForHousehold(me, answeredId, body)
    if (route === 'POST /budget/personal-charge-suggestions') return this.suggest(me, body)
    if (decision === 'validations' && request.method() === 'POST') return this.addSuggested(me, suggestionId, body)
    if (decision === 'dismissals' && request.method() === 'POST') return this.dismiss(me, suggestionId)
    if (route === 'POST /budget/operation-validations') return this.validate(me, body)
    if (route === 'POST /budget/bank-readings') return this.read(body)
    if (transferId !== undefined && action === 'declarations') return this.declare(me, transferId, body)
    if (transferId !== undefined && action === 'reminders') {
      const transfer = this.transfers.find(({ id }) => id === transferId)
      if (transfer === undefined) return problem(404, 'virement_introuvable')
      if (transfer.person.first_name === me.firstName) return problem(403, 'rappel_de_soi')
      if (this.remindedOn.get(transferId) === this.today) return problem(429, 'rappel_deja_envoye')
      this.remindedOn.set(transferId, this.today)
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
    this.announce(transfer, 'declared')
    return {
      status: 201,
      json: { outcome: 'done', transfer: { ...transfer, person: { ...transfer.person, is_me: true } } } satisfies Answer<
        '/api/v1/budget/transfers/{virement_id}/declarations',
        'post',
        201
      >,
    }
  }

  private announce(transfer: HeldTransfer, source: NonNullable<Transfer['announced_source']>) {
    Object.assign(transfer, { state: 'announced', announced_at: `${this.today}T09:00:00Z`, announced_source: source, version: transfer.version + 1 })
  }

  /**
   * « C'est ton virement vers le compte joint ? », par le titulaire seul : `yes` annonce son virement de décembre et range le débit en
   * « Virement vers le joint ». Le « non » n'est pas joué ici.
   */
  private answerTransferLink(me: Person, id: string, body: Record<string, unknown>): Reply {
    const operation = this.operations.find((one) => one.id === id)
    if (operation === undefined) return problem(404, 'introuvable')
    if (operation.owner?.first_name !== me.firstName) return problem(403, 'compte_d_un_autre')
    if (operation.question !== 'transfer_to_joint') return problem(409, 'question_close')
    if (body.answer !== 'yes') return problem(422, 'requete_invalide')
    const transfer = this.transfers.find(({ person, month }) => person.first_name === me.firstName && month === NEXT_MONTH)!
    this.announce(transfer, 'personal_validation')
    Object.assign(operation, { label: { kind: 'transfer_to_joint', ...NO_TARGET }, question: null, version: operation.version + 1 })
    this.markValidated(me, operation)
    return { status: 200, json: this.operationFor(me, operation) satisfies Answer<'/api/v1/budget/operations/{id}/transfer-link-answers', 'post'> }
  }

  /** Les accès que le foyer lit : le joint d'abord, puis le perso de Sam, que lui seul gère. */
  private connections(me: Person): Schemas['ConnexionBancaire'][] {
    const sam = me === this.people[0]
    const personal: Schemas['ConnexionBancaire'] = {
      id: this.personalConnectionId,
      version: 1,
      account_use: 'personal',
      state: 'connected',
      read_state: 'ok',
      valid_until: '2027-05-12T20:00:00Z',
      can_manage: sam,
      owner: { first_name: 'Sam', is_me: sam },
      accounts: [{ id: this.personalAccountId, last4: '5310', kind: 'CACC', chosen: true }],
    }
    return [...(this.bank === 'none' ? [] : [this.connection(me)]), ...(this.personalConnected ? [personal] : [])]
  }

  /**
   * Débrancher, par le donneur seul, à la version lue (`If-Match`) ; rejoué, `204`. Le joint perd ses opérations non validées, les
   * validées et les totaux restent ; le perso perd toutes ses opérations, les avances qu'elles ont faites restent.
   */
  private disconnect(me: Person, id: string, request: Request): Reply {
    if (id !== this.connectionId && id !== this.personalConnectionId) return problem(404, 'introuvable')
    const connection = this.connections(me).find((one) => one.id === id)
    if (connection === undefined) return { status: 204 }
    if (!connection.can_manage) return problem(403, 'compte_d_un_autre')
    if (request.headers()['if-match'] !== `"v${connection.version}"`) return problem(412, 'version_perimee')
    const joint = connection.account_use === 'joint'
    if (joint) this.bank = 'none'
    else this.personalConnected = false
    const kept = this.operations.filter(({ scope, status }) => (joint ? scope === 'personal' || status === 'validated' : scope === 'household'))
    this.operations.splice(0, this.operations.length, ...kept)
    return { status: 204 }
  }

  /** Une lecture de la banque : ce qu'elle trouve se range, sauf quand la banque ne répond pas. */
  private read(body: Record<string, unknown>): Reply {
    if (body.connection_id !== this.connectionId) return problem(404, 'introuvable')
    const at = `${this.today}T09:00:00Z`
    if (this.bank !== 'down') {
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
        outcome: this.bank === 'down' ? 'unreachable' : 'ok',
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
    if (!this.sortedBy(me, operation)) return problem(403, 'compte_d_un_autre')
    if (request.headers()['if-match'] !== `"v${operation.version}"`) return problem(412, 'version_perimee')
    const asked = body.label as Pick<Label, 'kind' | 'charge_id' | 'seat_id'>
    const chosen = this.choices(operation).find(
      ({ kind, charge_id, seat_id }) => kind === asked.kind && charge_id === asked.charge_id && seat_id === asked.seat_id,
    )
    if (chosen === undefined) return problem(422, 'etiquette_inconnue')
    operation.label = chosen
    operation.estimated = false
    operation.chosen = true
    operation.version += 1
    const pattern = this.patterns.get(operation.id)
    // Seule une correction vers un poste devient une règle, ici ; celle d'un compte perso ne vaut que pour les comptes perso.
    const retained_rule: Schemas['RegleRetenue'] | null =
      body.remember_rule === true && pattern !== undefined && chosen.kind === 'post'
        ? {
            id: randomUUID(),
            pattern,
            scope: operation.scope,
            source: 'correction',
            target: { ...chosen, kind: chosen.kind },
            created_at: `${this.today}T09:00:00Z`,
            created_by: { first_name: me.firstName, is_me: true },
            example_label: null,
          }
        : null
    return { status: 200, json: { operation: this.operationFor(me, operation), retained_rule } satisfies Answer<'/api/v1/budget/operations/{id}', 'patch'> }
  }

  /**
   * « Tout valider » : chaque opération étiquetée, à sa version, se valide et monte son poste (le perso, ses thèmes dans « Mon compte ») ;
   * les autres restent, et le perso de l'autre est refusé.
   */
  private validate(me: Person, body: Record<string, unknown>): Reply {
    const asked = body.operations as { id: string; version: number }[]
    const results = asked.map(({ id, version }): Schemas['ResultatDUneLigne'] => {
      const operation = this.operations.find((one) => one.id === id)
      if (operation === undefined) return { id, result: 'not_found', version: null }
      if (!this.sortedBy(me, operation)) return { id, result: 'forbidden', version: operation.version }
      if (operation.version !== version) return { id, result: 'stale_version', version: operation.version }
      if (operation.label === null) return { id, result: 'needs_label', version }
      this.markValidated(me, operation)
      const post = this.posts.find(({ id: postId }) => postId === operation.label?.charge_id)
      if (post !== undefined) post.spent += operation.amount.amount_cents
      return { id, result: 'validated', version }
    })
    return { status: 200, json: { results } satisfies Answer<'/api/v1/budget/operation-validations', 'post'> }
  }

  /** L'opération validée par `me`, aujourd'hui. */
  private markValidated(me: Person, operation: Operation) {
    Object.assign(operation, { status: 'validated', validated_at: `${this.today}T21:00:00Z`, validated_by: { first_name: me.firstName, is_me: true } })
  }

  /**
   * « C'était pour le foyer ? » : `yes` n'écrit rien et rend le brouillon de l'avance, sur la charge du foyer que le libellé évoque ;
   * `no` range l'opération « Pas prévu » (le monde ne reconnaît aucune charge « à moi » dans un libellé).
   */
  private answerForHousehold(me: Person, id: string, body: Record<string, unknown>): Reply {
    const operation = this.operations.find((one) => one.id === id)
    if (operation === undefined) return problem(404, 'introuvable')
    if (operation.owner?.first_name !== me.firstName) return problem(403, 'compte_d_un_autre')
    if (operation.label?.kind === 'for_household') return problem(409, 'deja_pour_le_foyer')
    if (body.answer === 'yes') {
      const charge = this.sharedCharges().find(({ label }) => label === this.evoked.get(id))
      return {
        status: 200,
        json: {
          operation: this.operationFor(me, operation),
          advance_draft: {
            charge_id: charge?.id ?? null,
            kind: charge?.nature ?? null,
            amount: operation.amount,
            incurred_on: operation.date,
            payer_seat_id: me.seatId,
          },
        } satisfies Answer<'/api/v1/budget/operations/{id}/household-answers', 'post'>,
      }
    }
    if (body.answer !== 'no') return problem(422, 'requete_invalide')
    Object.assign(operation, { label: { kind: 'unplanned', ...NO_TARGET }, question: null, version: operation.version + 1 })
    return {
      status: 200,
      json: { operation: this.operationFor(me, operation), advance_draft: null } satisfies Answer<'/api/v1/budget/operations/{id}/household-answers', 'post'>,
    }
  }

  /**
   * « Valider » le bloc d'avance : l'avance se note, confirmée, se retire du prochain virement de Sam et monte son poste ; l'opération
   * se valide « pour le foyer », une seule fois.
   */
  private advanceForHousehold(me: Person, id: string, body: Record<string, unknown>): Reply {
    const operation = this.operations.find((one) => one.id === id)
    if (operation === undefined) return problem(404, 'introuvable')
    if (operation.owner?.first_name !== me.firstName) return problem(403, 'compte_d_un_autre')
    if (operation.label?.kind === 'for_household') return problem(409, 'deja_pour_le_foyer')
    const block = body as Schemas['AvanceDuBrouillon']
    const charge = this.sharedCharges().find(({ id: chargeId, nature }) => chargeId === block.charge_id && nature === block.kind)
    if (charge === undefined) return problem(422, 'requete_invalide')
    if (block.amount.amount_cents <= 0 || block.amount.amount_cents > operation.amount.amount_cents) return problem(422, 'montant_au_dela')
    const advance: HeldAdvance = {
      kind: charge.nature === 'post' ? 'expense' : 'advance',
      lines: [{ chargeId: charge.id, label: charge.label, nature: charge.nature, cents: block.amount.amount_cents }],
      incurredOn: ADVANCED_ON,
      id: randomUUID(),
      version: 1,
      cancelled: false,
    }
    this.advances.push(advance)
    Object.assign(operation, { label: { kind: 'for_household', ...NO_TARGET }, question: null, version: operation.version + 1 })
    this.markValidated(me, operation)
    return {
      status: 201,
      json: { advance: this.held(me, advance), operation: this.operationFor(me, operation) } satisfies Answer<
        '/api/v1/budget/operations/{id}/household-advances',
        'post',
        201
      >,
    }
  }

  private openThread(): Reply {
    const thread: Thread = { id: randomUUID(), messages: [], pending_block: null, last_block: null, last_turn: null }
    this.threads.unshift(thread)
    return { status: 201, json: { id: thread.id } }
  }

  /**
   * Un tour, rendu en JSON (le front lit aussi bien un flux) : la phrase du critère 11 donne un bloc d'avance, et la réponse de Popote
   * est son récapitulatif, comme dans l'API ; rien ne s'écrit avant « Valider ».
   */
  private playTurn(me: Person, thread: Thread, body: Record<string, unknown>): Reply {
    const text = String(body.text)
    const block = text === THREE_CHARGES_SENTENCE ? this.advanceBlock(me) : null
    const segments = block?.content.summary ?? NOT_UNDERSTOOD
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

  /**
   * Le bloc `avance` des trois charges, comme `compose_money` dans l'API : ce que le compte joint doit à Sam, et son prochain
   * virement, avant et après ce retrait. Le monde ne joue ni l'avance dite pour l'autre ni celle qui dépasse le virement.
   */
  private advanceBlock(me: Person): Schemas['AdvanceBlock'] {
    const target = this.deducted()
    if (me !== this.people[0] || target?.month !== NEXT_MONTH) throw new Error('le monde ne joue que l’avance de Sam, retirée de décembre')
    const owed = THREE_CHARGES.reduce((total, { cents }) => total + cents, 0)
    const before = this.seen(me, target).amount.amount_cents
    if (owed > before) throw new Error('le monde ne joue pas l’avance qui dépasse le virement')
    // L'API ne récapitule que des charges du budget.
    for (const { label } of THREE_CHARGES) this.fixedNamed(label)
    const listed = THREE_CHARGES.map(({ label, cents }) => `${label} ${written(cents)}`).join(', ')
    return {
      id: randomUUID(),
      version: 1,
      kind: 'avance',
      day: this.today,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      state: 'pending',
      can_validate: true,
      recompose_reason: null,
      content: {
        payer: this.payer(me),
        incurred_on: this.today,
        lines: THREE_CHARGES.map(({ label, cents }) => ({ label, amount: euros(cents) })),
        cash: false,
        place: null,
        owed: euros(owed),
        state: 'confirmed',
        deduct_month: target.month,
        transfer_before: euros(before),
        transfer_after: euros(before - owed),
        carried: null,
        summary: [
          { t: 'gras', v: 'Trois charges à deux, payées par toi :' },
          { t: 'txt', v: ` ${listed}. ` },
          { t: 'gras', v: `Le compte joint te doit ${written(owed)}.` },
          { t: 'txt', v: ` Je les retire de ton virement de décembre : ${written(before - owed)} au lieu de ${written(before)}.` },
        ],
      },
    }
  }

  /**
   * « Valider » le bloc d'avance, à la version vue : l'avance se note une fois, confirmée, et se retire du prochain virement de Sam ;
   * Popote conclut dans le fil (`conclude_money`).
   */
  private validateAdvance(me: Person, thread: Thread, id: string, body: Record<string, unknown>): Reply {
    const block = thread.last_block
    if (block?.id !== id || block.kind !== 'avance') return problem(404, 'bloc_introuvable')
    if (block.state !== 'pending') return problem(409, 'bloc_deja_traite', { block })
    if (body.version !== block.version) return problem(409, 'bloc_version_perimee', { block })
    if (body.action !== 'valider') return problem(422, 'requete_invalide')
    const advance: HeldAdvance = {
      kind: 'advance',
      lines: block.content.lines.map(({ label, amount }) => ({ chargeId: this.fixedNamed(label).id, label, nature: 'fixed', cents: amount.amount_cents })),
      incurredOn: block.content.incurred_on,
      id: randomUUID(),
      version: 1,
      cancelled: false,
    }
    this.advances.push(advance)
    const paid = this.seen(me, this.deducted()!).amount.amount_cents
    thread.messages.push({
      role: 'assistant',
      at: new Date().toISOString(),
      segments: [
        { t: 'gras', v: "C'est noté." },
        { t: 'txt', v: ` Le compte joint te doit ${written(totalOf(advance))}, retirés de ton virement de décembre : tu verses ${written(paid)}.` },
      ],
      block_ref: null,
      action: null,
      turn_id: null,
    })
    Object.assign(thread, { pending_block: null, last_block: { ...block, state: 'validated' } })
    return {
      status: 200,
      json: { block: thread.last_block!, meal_entry: null, advance: this.held(me, advance) } satisfies Schemas['BlockValidated'],
    }
  }

  private fixedNamed(label: string): Fixed {
    const charge = this.fixed.find((one) => one.label === label)
    if (charge === undefined) throw new Error(`charge fixe inconnue : ${label}`)
    return charge
  }

  /** « Je l'ajoute à tes charges ? » : la suggestion d'un débit « Pas prévu » de mon perso, tirée de son enseigne ; redemandée, la même. */
  private suggest(me: Person, body: Record<string, unknown>): Reply {
    const operation = this.operations.find(({ id }) => id === body.operation_id)
    if (operation === undefined) return problem(404, 'introuvable')
    if (operation.owner?.first_name !== me.firstName) return problem(403, 'compte_d_un_autre')
    if (operation.label?.kind !== 'unplanned') return problem(409, 'hors_pas_prevu')
    const known = this.suggestions.find(({ operation_id }) => operation_id === operation.id)
    if (known !== undefined) return { status: 200, json: known satisfies Answer<'/api/v1/budget/personal-charge-suggestions', 'post'> }
    const brand = this.brands.get(operation.id)
    const suggestion: Schemas['Suggestion'] = {
      id: String(body.id),
      operation_id: operation.id,
      month: MONTH,
      state: 'open',
      theme: brand?.theme ?? null,
      suggested_code: brand?.code ?? null,
      suggested_name: brand?.label ?? null,
      charge_id: null,
    }
    this.suggestions.push(suggestion)
    return { status: 201, json: suggestion satisfies Answer<'/api/v1/budget/personal-charge-suggestions', 'post', 201> }
  }

  /** « Valider » la suggestion : la charge « à moi » se pose, le prévu de son thème monte, et l'opération se valide dessus. */
  private addSuggested(me: Person, id: string, body: Record<string, unknown>): Reply {
    const suggestion = this.suggestions.find((one) => one.id === id)
    if (suggestion === undefined) return problem(404, 'suggestion_introuvable')
    const operation = this.operations.find((one) => one.id === suggestion.operation_id)!
    if (operation.owner?.first_name !== me.firstName) return problem(403, 'compte_d_un_autre')
    if (suggestion.state !== 'open') return problem(409, 'suggestion_close')
    const asked = body as Schemas['ChargeDeLaSuggestion']
    // Le prévu d'un thème est celui du mois : le monde ne pose que des charges mensuelles.
    if (asked.period !== 'month') return problem(422, 'requete_invalide')
    const post = { id: randomUUID(), label: asked.name, theme: asked.theme, planned: asked.amount.amount_cents }
    this.personalPosts.push(post)
    Object.assign(operation, { label: { ...NO_TARGET, kind: 'post', charge_id: post.id, charge_label: post.label }, version: operation.version + 1 })
    this.markValidated(me, operation)
    Object.assign(suggestion, { state: 'validated', charge_id: post.id })
    return {
      status: 200,
      json: {
        suggestion,
        charge: {
          id: post.id,
          scope: 'seat',
          owner_seat_id: me.seatId,
          label: post.label,
          code: suggestion.suggested_code,
          theme: post.theme,
          amount: asked.amount,
          monthly: asked.amount,
          period: 'month',
          due_month: null,
          nature: 'post',
          version: 1,
        },
        operation: this.operationFor(me, operation),
      } satisfies Answer<'/api/v1/budget/personal-charge-suggestions/{id}/validations', 'post'>,
    }
  }

  /** « Non, juste cette fois » : la suggestion se clôt et l'opération reste « Pas prévu ». */
  private dismiss(me: Person, id: string): Reply {
    const suggestion = this.suggestions.find((one) => one.id === id)
    if (suggestion === undefined) return problem(404, 'suggestion_introuvable')
    const operation = this.operations.find((one) => one.id === suggestion.operation_id)!
    if (operation.owner?.first_name !== me.firstName) return problem(403, 'compte_d_un_autre')
    if (suggestion.state === 'validated') return problem(409, 'suggestion_close')
    suggestion.state = 'dismissed'
    return { status: 200, json: suggestion satisfies Answer<'/api/v1/budget/personal-charge-suggestions/{id}/dismissals', 'post'> }
  }

  /**
   * Les étiquettes d'une opération, comme l'API. Au joint, selon son sens : un débit va à un poste ou à une charge fixe, un crédit au
   * virement d'une place ; l'un et l'autre peuvent n'être « Pas une dépense à deux » ou « Autre ». Au perso, une charge « à moi »,
   * « Pas prévu » ou « Autre ».
   */
  private choices({ direction, scope }: Pick<Operation, 'direction' | 'scope'>): Choice[] {
    if (scope === 'personal')
      return [
        ...this.personalPosts.map(({ id, label }) => ({ kind: 'post' as const, charge_id: id, charge_label: label, seat_id: null, seat_name: null })),
        { kind: 'unplanned', ...NO_TARGET },
        { kind: 'other', ...NO_TARGET },
      ]
    const fitting: Choice[] =
      direction === 'debit'
        ? [
            ...this.posts.map(({ id, label }) => ({ kind: 'post' as const, charge_id: id, charge_label: label, seat_id: null, seat_name: null })),
            ...this.fixed.map((charge) => this.fixedLabel(charge)),
          ]
        : this.people.map(({ seatId, firstName }) => ({
            kind: 'transfer' as const,
            charge_id: null,
            charge_label: null,
            seat_id: seatId,
            seat_name: firstName,
          }))
    return [...fitting, { kind: 'not_shared', ...NO_TARGET }, { kind: 'other', ...NO_TARGET }]
  }

  private fixedLabel({ id, label }: Pick<Fixed, 'id' | 'label'>): Choice {
    return { kind: 'fixed', charge_id: id, charge_label: label, seat_id: null, seat_name: null }
  }

  /** La charge que paie une dépense à la main (un poste) ou une avance (une charge fixe). */
  private chargeOf({ kind, label }: SeedAdvance): Post | Fixed {
    const charge = kind === 'expense' ? this.posts.find((one) => one.label === label) : this.fixed.find((one) => one.label === label)
    if (charge === undefined) throw new Error(`charge inconnue pour une avance : ${label}`)
    return charge
  }

  /** « Annuler » une dépense à la main ou une avance : seule la personne qui l'a payée le peut ; rejouée, l'annulation ne refait rien. */
  private cancel(me: Person, id: string): Reply {
    const advance = this.advances.find((one) => one.id === id)
    if (advance === undefined) return problem(404, 'avance_introuvable')
    if (me !== this.people[0]) return problem(403, 'reserve_au_payeur')
    if (advance.cancelled)
      return {
        status: 200,
        json: { outcome: 'already_done', advance: this.held(me, advance) } satisfies Answer<'/api/v1/budget/advances/{avance_id}/cancellations', 'post', 200>,
      }
    advance.cancelled = true
    advance.version += 1
    return {
      status: 201,
      json: { outcome: 'done', advance: this.held(me, advance) } satisfies Answer<'/api/v1/budget/advances/{avance_id}/cancellations', 'post', 201>,
    }
  }

  /** « Payée deux fois ? » : l'opération se range sur la charge avancée ; « Je m'étais trompé » annule aussi l'avance. */
  private answerDouble(me: Person, id: string, request: Request, body: Record<string, unknown>): Reply {
    const operation = this.operations.find((one) => one.id === id)
    if (operation === undefined) return problem(404, 'introuvable')
    if (request.headers()['if-match'] !== `"v${operation.version}"`) return problem(412, 'version_perimee')
    const advance = this.doubles.get(id)
    if (advance === undefined) return problem(409, 'sans_double_paiement')
    if (me !== this.people[0]) return problem(403, 'reserve_au_payeur')
    if (body.double_payment !== 'paid_twice' && body.double_payment !== 'mistaken') return problem(422, 'requete_invalide')
    this.doubles.delete(id)
    if (body.double_payment === 'mistaken') {
      advance.cancelled = true
      advance.version += 1
    }
    const [paid] = advance.lines
    Object.assign(operation, { label: this.fixedLabel({ id: paid.chargeId, label: paid.label }), question: null, version: operation.version + 1 })
    return { status: 200, json: { operation, retained_rule: null } satisfies Answer<'/api/v1/budget/operations/{id}', 'patch'> }
  }

  /** Les dépenses à la main et les avances du mois, payées par Sam, qui ne sont pas annulées. */
  private active(): HeldAdvance[] {
    return this.advances.filter(({ cancelled }) => !cancelled)
  }

  /** Ce que Sam a avancé ce mois-ci, et que le compte joint lui doit. */
  private advanced(): number {
    return this.active().reduce((total, advance) => total + totalOf(advance), 0)
  }

  /** Le virement de Sam dont ses avances se retirent : le premier qu'il n'a ni annoncé ni versé. */
  private deducted(): HeldTransfer | undefined {
    return this.transfers.find(({ person, state }) => person.first_name === this.people[0].firstName && state === 'to_pay')
  }

  /** Un virement tel que l'API le rend à `me` : celui dont les avances se retirent est diminué d'autant. */
  private seen(me: Person, transfer: HeldTransfer): Transfer {
    const advanced = transfer === this.deducted() ? this.advanced() : 0
    return {
      ...transfer,
      amount: euros(transfer.amount.amount_cents - advanced),
      person: { ...transfer.person, is_me: transfer.person.first_name === me.firstName },
      reminded_today: this.remindedOn.get(transfer.id) === this.today,
    }
  }

  private payer(me: Person) {
    return { first_name: this.people[0].firstName, is_me: me === this.people[0] }
  }

  private advancesOfMonth(me: Person): Schemas['AvanceDuMois'][] {
    return this.active().map((advance) => ({
      id: advance.id,
      version: advance.version,
      kind: advance.kind,
      label: advance.lines.map(({ label }) => label).join(', '),
      amount: euros(totalOf(advance)),
      payer: this.payer(me),
      incurred_on: advance.incurredOn,
      state: 'confirmed',
      can_cancel: me === this.people[0],
      recurring: false,
    }))
  }

  private held(me: Person, advance: HeldAdvance): Schemas['Avance'] {
    return {
      id: advance.id,
      version: advance.version,
      state: advance.cancelled ? 'cancelled' : 'confirmed',
      cancelled_at: advance.cancelled ? `${this.today}T09:00:00Z` : null,
      counted_month: MONTH,
      deduct_month: this.deducted()?.month ?? null,
      double_payment: false,
      incurred_on: advance.incurredOn,
      lines: advance.lines.map(({ chargeId, label, nature, cents }) => ({ kind: nature, charge_id: chargeId, label, amount: euros(cents) })),
      mode: 'deduct',
      payer: this.payer(me),
      recurring: false,
      said_by: null,
      total: euros(totalOf(advance)),
    }
  }

  /** La carte « Tu as avancé… » (§ 6) : ce que Sam a payé de son compte, et le virement qui en est diminué. */
  private advanceCards(me: Person): BudgetState['advances'] {
    const advanced = this.advanced()
    if (advanced === 0) return []
    const target = this.deducted()
    return [
      {
        person: this.payer(me),
        advanced: euros(advanced),
        next_month: target?.month ?? null,
        next_transfer: target === undefined ? null : this.seen(me, target).amount,
      },
    ]
  }

  private doublePayments(me: Person): BudgetState['double_payments'] {
    return [...this.doubles].map(([operationId, advance]) => {
      const operation = this.operations.find(({ id }) => id === operationId)!
      const [paid] = advance.lines
      return {
        operation_id: operationId,
        operation_version: operation.version,
        op_date: operation.date,
        paid: operation.amount,
        advance_id: advance.id,
        advanced: euros(paid.cents),
        charge_id: paid.chargeId,
        label: paid.label,
        incurred_on: advance.incurredOn,
        payer: this.payer(me),
        can_answer: me === this.people[0],
      }
    })
  }

  /** Une opération du joint ou du perso de Sam, à ranger ou déjà validée par lui ; `post` désigne une charge de son compte. */
  private operationOf(
    {
      bankLabel,
      cents,
      post,
      direction = 'debit',
      pattern,
      alreadyAdvanced = false,
      forHousehold,
      unplanned = false,
      brand,
      transferToJoint = false,
    }: SeedOperation,
    scope: Operation['scope'] = 'household',
    status: 'to_sort' | 'validated' = 'to_sort',
  ): Operation {
    const id = randomUUID()
    if (pattern !== undefined) this.patterns.set(id, pattern)
    if (forHousehold != null && !this.sharedCharges().some(({ label }) => label === forHousehold)) throw new Error(`charge du foyer inconnue : ${forHousehold}`)
    if (forHousehold !== undefined) this.evoked.set(id, forHousehold)
    if (brand !== undefined) this.brands.set(id, pastilleOf(brand))
    if (alreadyAdvanced) {
      const advance = this.advances.find(({ kind }) => kind === 'advance')
      if (advance === undefined) throw new Error(`aucune avance que ${bankLabel} paierait une deuxième fois`)
      this.doubles.set(id, advance)
    }
    const charge = post === null ? undefined : (scope === 'household' ? this.posts : this.personalPosts).find(({ label }) => label === post)
    if (post !== null && charge === undefined) throw new Error(`poste inconnu : ${post}`)
    const validated = status === 'validated'
    return {
      id,
      version: 1,
      date: '2026-11-12',
      counted_month: MONTH,
      direction,
      amount: euros(cents),
      bank_label: bankLabel,
      label: unplanned
        ? { kind: 'unplanned', ...NO_TARGET }
        : charge === undefined
          ? null
          : { ...NO_TARGET, kind: 'post', charge_id: charge.id, charge_label: charge.label },
      status,
      estimated: false,
      chosen: false,
      question: alreadyAdvanced ? 'double_payment' : forHousehold !== undefined ? 'for_household' : transferToJoint ? 'transfer_to_joint' : null,
      validated_at: validated ? '2026-11-05T21:00:00Z' : null,
      validated_by: validated ? { first_name: 'Sam', is_me: false } : null,
      scope,
      owner: scope === 'personal' ? { first_name: 'Sam', is_me: false } : null,
      transfer_answers: [],
    }
  }

  /** L'opération telle que `me` la lit : `is_me` dit si elle est à lui (le titulaire d'un perso) et s'il l'a validée. */
  private operationFor(me: Person, operation: Operation): Operation {
    const named = (person: Operation['owner']) => person && { ...person, is_me: person.first_name === me.firstName }
    return { ...operation, owner: named(operation.owner), validated_by: named(operation.validated_by) }
  }

  /** Seul le titulaire d'un perso le range ; le joint, chacun des deux. */
  private sortedBy(me: Person, { owner }: Operation): boolean {
    return owner === null || owner.first_name === me.firstName
  }

  /** Les charges à deux du budget posé : les postes et les charges fixes, ce qu'une avance peut payer. */
  private sharedCharges(): Schemas['Charge'][] {
    const shared = ({ id, label, theme }: Post | Fixed, cents: number, nature: Schemas['Charge']['nature']): Schemas['Charge'] => ({
      id,
      scope: 'shared',
      owner_seat_id: null,
      label,
      code: null,
      theme,
      amount: euros(cents),
      monthly: euros(cents),
      period: 'month',
      due_month: null,
      nature,
      version: 1,
    })
    return [...this.posts.map((one) => shared(one, one.planned, 'post')), ...this.fixed.map((one) => shared(one, one.cents, 'fixed'))]
  }

  /** Le budget posé (B2), réduit à ses places et à ses charges à deux : « Mon compte » lit la place de chacun, le bloc d'avance les charges. */
  private setup(me: Person): Schemas['Setup'] {
    const charges = this.sharedCharges()
    return {
      state: 'posed',
      plan_version: 1,
      step: null,
      theme: null,
      month: MONTH,
      share_rule: 'income',
      places: this.people.map(({ seatId, firstName }, index) => ({
        id: seatId,
        slot: index + 1,
        display_name: firstName,
        is_me: seatId === me.seatId,
        linked: true,
        color_slot: index + 1,
        income: null,
        income_confirmed: true,
        income_editable: seatId === me.seatId,
        share_accepted: true,
      })),
      charges,
      totals: { shared: euros(charges.reduce((total, { amount }) => total + amount.amount_cents, 0)), seats: [] },
      forgotten: [],
    }
  }

  /**
   * « Mon compte » d'une place (§ 8.1), lu par l'un ou l'autre, géré par son titulaire seul : par thème, le prévu de ses charges
   * « à moi » et ce que ses opérations validées y ont dépensé ; puis toutes ses opérations du mois.
   */
  private personalOverview(me: Person, seatId: string): Reply {
    const owner = this.people.find((person) => person.seatId === seatId)
    if (owner === undefined) return problem(404, 'place_introuvable')
    const operations = this.operations.filter((operation) => operation.owner?.first_name === owner.firstName)
    const posts = owner === this.people[0] ? this.personalPosts : []
    const spentOn = (chargeIds: string[]) =>
      operations
        .filter(({ status, label }) => status === 'validated' && label?.charge_id != null && chargeIds.includes(label.charge_id))
        .reduce((total, { amount }) => total + amount.amount_cents, 0)
    const themes = [...new Set(posts.map(({ theme }) => theme))]
      .sort((first, second) => first - second)
      .map((theme) => {
        const ofTheme = posts.filter((post) => post.theme === theme)
        const planned = ofTheme.reduce((total, post) => total + post.planned, 0)
        const spent = spentOn(ofTheme.map(({ id }) => id))
        return {
          theme,
          planned: euros(planned),
          spent: euros(spent),
          remaining: euros(Math.max(planned - spent, 0)),
          over_by: euros(Math.max(spent - planned, 0)),
        }
      })
    const unplanned = operations.filter(({ status, label }) => status === 'validated' && label?.kind === 'unplanned')
    return {
      status: 200,
      json: {
        month: MONTH,
        owner: { first_name: owner.firstName, is_me: owner === me },
        can_manage: owner === me,
        themes,
        expected_fixed: [],
        unplanned: { count: unplanned.length, total: euros(unplanned.reduce((total, { amount }) => total + amount.amount_cents, 0)) },
        accounts:
          this.personalConnected && owner === this.people[0]
            ? [
                {
                  id: this.personalAccountId,
                  bank_name: BANK_NAME,
                  last4: '5310',
                  consent_state: 'connected',
                  last_ok_read_at: LAST_READ_AT,
                  read_state: 'fresh',
                },
              ]
            : [],
        latest_operations: operations.map((operation) => this.operationFor(me, operation)),
      } satisfies Answer<'/api/v1/budget/personal-accounts/{seat_id}/overview', 'get'>,
    }
  }

  /** Le partage selon les revenus : les parts de chaque mois (`SHARES`). */
  private shareOptions(): Answer<'/api/v1/budget/share-options', 'get'> {
    const sum = euros(SHARES[0] + SHARES[1])
    const parts = this.people.map(({ seatId }, index) => ({ seat_id: seatId, slot: index + 1, share: euros(SHARES[index]), effort_percent: null }))
    return { total: sum, custom_bps: null, rules: [{ rule: 'income', available: true, sum, parts }] }
  }

  private transferOf(person: Person, month: string, cents: number, receivedOn: string | null): HeldTransfer {
    return {
      id: randomUUID(),
      version: 1,
      forecast: false,
      calendar: 'open',
      month,
      person: { first_name: person.firstName, is_me: false, color_slot: this.people.indexOf(person) + 1 },
      seat_id: person.seatId,
      amount: euros(cents),
      state: receivedOn === null ? 'to_pay' : 'received',
      tied_credits: [],
      announced_at: null,
      announced_source: null,
      received: euros(receivedOn === null ? 0 : cents),
      received_on: receivedOn,
      reminded_today: false,
      shortfalls: [],
    }
  }

  private connection(me: Person): Schemas['ConnexionBancaire'] {
    const sam = me === this.people[0]
    return {
      id: this.connectionId,
      version: 2,
      account_use: 'joint',
      state: this.bank === 'down' ? 'unreachable' : 'connected',
      read_state: this.bank === 'down' ? 'failed' : 'ok',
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
    const quiet = { amount: null, count: null, days: null, other_already_paid: false, months: null, month: null, late: false, since: null, proposal_id: null }
    if (this.paused) return { ...quiet, situation: 'paused' }
    if (mine?.state === 'to_pay')
      return { ...quiet, situation: 'transfer_due', amount: mine.amount, month: mine.month, since: mine.month === MONTH ? 'month_start' : 'prepared' }
    if (mine?.state === 'announced') return { ...quiet, situation: 'transfer_announced', month: mine.month }
    if (mine?.state === 'received' && partner !== undefined && partner.state !== 'received')
      return { ...quiet, situation: 'transfer_received_other_pending', amount: mine.amount, month: mine.month }
    if (this.bank === 'down') return { ...quiet, situation: 'bank_unreachable' }
    if (toSort > 0) return { ...quiet, situation: 'to_sort', count: toSort }
    return { ...quiet, situation: 'all_sorted' }
  }

  /** L'état du Budget (B1) vu par `me` : son virement d'abord, les postes, le bloc du haut et ce que la bulle dit. */
  private budgetState(me: Person): BudgetState {
    const sam = me === this.people[0]
    const other = sam ? this.people[1] : this.people[0]
    const prepared = Number(this.today.slice(-2)) >= PREPARE_DAY
    const focus = prepared ? NEXT_MONTH : MONTH
    const ofMonth = (month: string) =>
      this.transfers
        .filter((transfer) => transfer.month === month)
        .map((transfer) => this.seen(me, transfer))
        .sort((first, second) => Number(second.person.is_me) - Number(first.person.is_me))
    const shown = ofMonth(focus)
    const sorting = this.operations.filter(({ status }) => status === 'to_sort')
    const household = sorting.filter(({ scope }) => scope === 'household').length
    const personalMine = sorting.filter(({ owner }) => owner?.first_name === me.firstName).length
    // Le compteur de chacun : le joint, plus son perso ; jamais celui de l'autre.
    const toSort = household + personalMine
    const toFinish = this.toFinish()
    return {
      today: this.today,
      month: MONTH,
      days_left: 30 - Number(this.today.slice(-2)),
      currency: 'EUR',
      setup: { state: this.paused ? 'paused' : 'posed', started: true, step: null, theme: null, tracking_from: '2026-10-01', transfers_from: '2026-11-01' },
      partner: this.paused ? { joined: false, first_name: null } : { joined: true, first_name: other.firstName },
      my_share: { state: 'accepted', amount: shown.find(({ person }) => person.is_me)!.amount },
      pending_for_me: { proposal: null, advances_to_confirm: [] },
      bubble: this.bubble(
        shown.find(({ person }) => person.is_me),
        shown.find(({ person }) => !person.is_me),
        toSort,
      ),
      to_finish: toFinish,
      transfers: ofMonth(MONTH),
      late_transfers: [],
      next_transfers: prepared ? ofMonth(NEXT_MONTH) : [],
      transfers_focus: prepared ? 'next' : 'current',
      calendar: {
        state: 'open',
        prepared_on: prepared ? `${MONTH}-${PREPARE_DAY}` : '2026-10-29',
        next_prepare_on: `${prepared ? NEXT_MONTH : MONTH}-${PREPARE_DAY}`,
      },
      month_paid: true,
      advances: this.advanceCards(me),
      double_payments: this.doublePayments(me),
      posts: this.posts.map((post) => {
        const cents = this.spentOn(post)
        return {
          charge_id: post.id,
          label: post.label,
          spent: euros(cents),
          planned: euros(post.planned),
          over_by: cents > post.planned ? euros(cents - post.planned) : null,
          due_month: null,
        }
      }),
      fixed: { passed: 3, total: 3, items: [] },
      to_sort: { count: toSort, pending_at_bank: this.pendingAtBank, household, personal_mine: personalMine },
      set_aside: { total: euros(0), leftover_to_decide: euros(0), to_take: euros(0), to_deduct: euros(0), prepaid_transfers: euros(0) },
      leftover: { state: 'none', months: [], amount: null, shares: [], choice: null, proposed_choice: null, proposed_always: null, proposer: null, effective_month: null, rule: 'ask' },
      personal: {
        any_connected: this.personalConnected,
        mine: { connected: this.personalConnected && sam, to_sort: personalMine, read_state: this.personalConnected && sam ? 'fresh' : 'none' },
        partner: { connected: this.personalConnected && !sam },
      },
      review: { month: '2026-10', state: 'done', defaulted: false, reason: 'review', figures_read_at: null },
      bank: this.bankState(me),
      tile: this.paused ? { state: 'paused' } : { state: 'remaining', remaining_cents: toFinish.amount?.amount_cents ?? null, month: MONTH },
    }
  }

  /** Ce qu'un poste a dépensé : les opérations validées du joint, et les dépenses à la main qui ne sont pas annulées. */
  private spentOn(post: Post): number {
    const advanced = this.active().flatMap(({ lines }) => lines.filter(({ nature, chargeId }) => nature === 'post' && chargeId === post.id))
    return post.spent + advanced.reduce((total, { cents }) => total + cents, 0)
  }

  /**
   * « Pour finir novembre » (§ 6). Avec la banque, le solde lu moins ce qui est gardé ; sans banque, le solde part des virements
   * annoncés, moins les dépenses notées (ici, celles des postes), et n'existe pas tant que rien n'est annoncé.
   */
  private toFinish(): NonNullable<BudgetState['to_finish']> {
    const spent = this.posts.reduce((total, { spent: cents }) => total + cents, 0)
    const announced = this.transfers.filter(({ month, state }) => month === MONTH && state !== 'to_pay')
    const balance =
      this.bank !== 'none'
        ? TO_FINISH_BEFORE_SPENDING + KEPT - spent
        : announced.length === 0
          ? null
          : announced.reduce((total, { amount }) => total + amount.amount_cents, 0) - spent
    const amount = balance === null ? null : balance - KEPT
    return {
      mode: 'finish',
      state: amount === null ? 'no_balance_yet' : amount < 0 ? 'negative' : 'ok',
      note: null,
      starts_on: null,
      amount: amount === null ? null : euros(amount),
      // Par jour, aujourd'hui compris, à l'euro inférieur, comme `budget_finir_le_mois`.
      per_day: amount === null || amount < 0 ? null : euros(Math.floor(amount / (31 - Number(this.today.slice(-2))) / 100) * 100),
      balance: balance === null ? null : euros(balance),
      balance_kind: this.bank === 'none' ? 'estimated' : 'closingBooked',
      pending_debit: euros(0),
      reserved: { total: euros(KEPT), items: [{ charge_id: this.reservedId, label: 'Copropriété', due_month: '2027-01', amount: euros(KEPT) }] },
      cushion: euros(0),
      shortfalls: [],
      partial: false,
      read_at: this.bank === 'none' ? null : LAST_READ_AT,
      read_state: this.bank === 'none' ? 'none' : this.bank === 'down' ? 'stale' : 'fresh',
    }
  }

  private bankState(me: Person): BudgetState['bank'] {
    if (this.bank === 'none')
      return {
        state: 'none',
        bank_name: null,
        granted_by: null,
        valid_until: null,
        access_days_left: null,
        can_take_over: false,
        unreachable_since: null,
        consents: [],
      }
    return {
      state: this.bank === 'down' ? 'unreachable' : 'connected',
      bank_name: BANK_NAME,
      granted_by: { first_name: 'Sam', is_me: me === this.people[0] },
      valid_until: '2027-05-12T20:00:00Z',
      access_days_left: 169,
      can_take_over: false,
      unreachable_since: this.bank === 'down' ? LAST_READ_AT : null,
      consents: [],
    }
  }
}
