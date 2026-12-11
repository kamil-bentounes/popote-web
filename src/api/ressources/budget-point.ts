import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import { ErreurApi } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Le point du mois (B10) : routes ABSENTES DU CONTRAT au moment d'écrire l'écran. Leurs formes sont écrites ici, à la main, d'après
 * la spec du monde Budget (§ 10), et passent par le vrai client : quand le contrat les portera, `MissingPaths` s'efface au profit de
 * `paths` et le type dira ce qui a changé. Tant qu'elles manquent, `routes-protegees.ts` ne les connaît pas : une `401` sur l'une
 * d'elles ne mène pas à « Session expirée ». La réponse à une proposition, elle, est au contrat (`/budget/proposals/{id}/answers`).
 */

type Amount = components['schemas']['Montant']
type Person = components['schemas']['PersonneNommee']
type Problem = components['schemas']['ProblemDetails']

export type LeftoverChoice = 'take' | 'cushion' | 'deduct'
export type ShortfallChoice = 'pay_more' | 'cover_from_cushion'

/** Une part, calculée et arrondie par l'API (« Sam : 39 € ») ; l'écran ne la calcule jamais. */
export interface ReviewShare {
  person: Person
  amount: Amount
}

export interface ReviewPost {
  charge_id: string
  label: string
  spent: Amount
  planned: Amount
  /** L'écart, signé : négatif sous le prévu (« −30 »), positif au-delà (« +24 »), nul pile. */
  gap: Amount
}

/** Une proposition ouverte sur le point : l'autre y répond par la route du contrat. */
export interface ReviewProposal<Choice> {
  id: string
  author: Person
  choice: Choice
}

export interface ReviewLeftover {
  /** `decided` : accepté, ou appliqué tout seul par la règle (`by_rule`). */
  state: 'to_decide' | 'proposed' | 'decided'
  /** Le reste à décider : celui du mois, et celui d'un point précédent resté sans réponse, déjà ajoutés par l'API. */
  amount: Amount
  months: string[]
  /** Ce que chacun reprendrait (« Le reprendre ») et ce que chacun verserait de moins (« Le déduire »), à l'euro inférieur. */
  take: ReviewShare[]
  deduct: ReviewShare[]
  /** Le premier virement pas encore préparé : celui que « Le déduire » baisserait. */
  deduct_month: string
  choice: LeftoverChoice | null
  by_rule: boolean
  proposal: (ReviewProposal<LeftoverChoice> & { always: boolean }) | null
  /** Qui a dit non à la dernière proposition ; la question est revenue pour les deux. */
  refused_by: Person | null
}

export interface ReviewShortfall {
  state: 'to_decide' | 'proposed' | 'decided'
  amount: Amount
  /** Ce que chacun verserait de plus, à l'euro supérieur, sur le premier virement pas encore préparé (`pay_more_month`). */
  pay_more: ReviewShare[]
  pay_more_month: string
  /** « Prendre sur le coussin » n'est proposé que si le coussin couvre le manque. */
  cushion_covers: boolean
  choice: ShortfallChoice | null
  proposal: ReviewProposal<'pay_more'> | null
  refused_by: Person | null
}

export interface MonthReview {
  /** Le mois clos, `YYYY-MM`. */
  month: string
  version: number
  /** `done` : l'un des deux a touché le bouton du bas ; la décision du reste peut encore attendre l'accord de l'autre. */
  state: 'due' | 'done'
  today: string
  /** L'autre membre du foyer : « C'est proposé à Léa. » */
  partner: Person
  /** La dernière lecture du compte, quand elle est plus ancienne que le point ; nulle sinon, et sans banque. */
  figures_read_at: string | null
  posts: ReviewPost[]
  fixed: { amount: Amount; gap: Amount }
  cushion: Amount
  outcome: 'leftover' | 'shortfall' | 'even'
  /** Ce qui reste ou ce qui a manqué ce mois-ci, toujours positif ; nul pile. */
  amount: Amount
  /** Les opérations du mois encore à ranger : elles se rangent d'abord. */
  to_sort: number
  /** Le prochain virement à préparer : « Le virement de janvier sera prêt le 29. » */
  next_transfer: { month: string; prepared_on: string }
  /** Nul quand rien ne se décide (l'arrondi ne rend 1 € à personne, ou un manque). */
  leftover: ReviewLeftover | null
  shortfall: ReviewShortfall | null
}

/** Ce que dit le bouton du bas : rien (« C'est noté »), la réponse au reste (« Proposer ») ou au manque. */
export interface Decision {
  leftover?: { choice: LeftoverChoice; always: boolean }
  shortfall?: ShortfallChoice
}

type Json<T> = { content: { 'application/json': T } }
type Fail = { content: { 'application/problem+json': Problem } }
type Fails = { 400: Fail; 401: Fail; 404: Fail; 409: Fail; 412: Fail; 422: Fail }

interface MissingPaths {
  '/api/v1/budget/reviews/current': {
    get: {
      responses: { 200: Json<MonthReview> } & Fails
    }
  }
  '/api/v1/budget/reviews/{month}/decisions': {
    post: {
      parameters: { path: { month: string }; header: { 'If-Match': string; 'Idempotency-Key': string } }
      requestBody: Json<Decision>
      responses: { 200: Json<MonthReview> } & Fails
    }
  }
}

const api = client as unknown as Client<MissingPaths>

/** Sous `['budget']` : relire l'état du budget après une écriture relit aussi le point. */
export const reviewOptions = queryOptions({
  queryKey: ['budget', 'point'],
  queryFn: ({ signal }) => lit(api.GET('/api/v1/budget/reviews/current', { signal })),
})

export const isNoReview = (error: unknown) => error instanceof ErreurApi && error.status === 404

/** Sans suspendre ; aucun point dû (`404`) ne remonte pas : l'écran rend la main à l'écran Budget. */
export const useReview = () =>
  useQuery({ ...reviewOptions, throwOnError: (error, query) => query.state.data === undefined && !isNoReview(error) })

export const postDecision = (review: Pick<MonthReview, 'month' | 'version'>, decision: Decision, key: CleIdempotence) =>
  lit(
    api.POST('/api/v1/budget/reviews/{month}/decisions', {
      params: { path: { month: review.month }, header: { 'If-Match': `"v${review.version}"`, 'Idempotency-Key': key } },
      body: decision,
    }),
  )

export const postAnswer = (proposalId: string, answer: 'accept' | 'refuse', key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/proposals/{proposition_id}/answers', {
      params: { path: { proposition_id: proposalId }, header: { 'Idempotency-Key': key } },
      body: { answer },
    }),
  )

export const fetchFreshReview = (queryClient: QueryClient) => queryClient.fetchQuery({ ...reviewOptions, staleTime: 0 })
