import { queryOptions, useQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import { nouvelleCle, type CleIdempotence } from '../idempotence'
import type { components } from '../schema'

export type PersonalOverview = components['schemas']['MonCompte']
export type PersonalOperation = components['schemas']['Operation']

/**
 * Le mois perso d'une place (B15), tel que l'API le calcule : par thème le prévu, le dépensé et le reste, les charges fixes
 * attendues, « Pas prévu » et les dernières opérations. Sous `['budget', …]` : toute écriture du budget le relit.
 */
export const personalOverviewOptions = (seatId: string) =>
  queryOptions({
    queryKey: ['budget', 'personal', seatId],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/personal-accounts/{seat_id}/overview', { params: { path: { seat_id: seatId } }, signal })),
  })

/** Sans suspendre, comme l'écran Budget ; une première lecture en panne remonte à la frontière d'erreur de la route. */
export const usePersonalOverview = (seatId: string) =>
  useQuery({ ...personalOverviewOptions(seatId), throwOnError: (_error, query) => query.state.data === undefined })

export type Suggestion = components['schemas']['Suggestion']
export type ChargeOfSuggestion = components['schemas']['ChargeDeLaSuggestion']
type Charge = components['schemas']['Charge']

/**
 * « Je l'ajoute à tes charges ? » (§ 8.1) pour un débit « Pas prévu » de mon compte : l'API ouvre la suggestion de l'opération, ou
 * rend celle qu'elle a déjà, écartée ou validée comprise. Rien d'autre ne s'écrit avant « Valider » : la demander est une lecture
 * qui ne change rien, d'où une requête, gardée sans fin. Hors de `['budget', …]` : relire le budget ne la redemande pas.
 */
export const suggestionOptions = (operationId: string) =>
  queryOptions({
    queryKey: ['budget-suggestions', operationId],
    queryFn: ({ signal }) =>
      lit(
        client.POST('/api/v1/budget/personal-charge-suggestions', {
          params: { header: { 'Idempotency-Key': nouvelleCle() } },
          body: { id: crypto.randomUUID(), operation_id: operationId },
          signal,
        }),
      ),
    staleTime: Infinity,
  })

/** Ce que « Valider » a fait : la charge posée, l'opération rangée dessus ; ou la charge du même nom déjà là, d'un autre montant. */
export type SuggestionValidation = { status: 'added'; suggestion: Suggestion; charge: Charge } | { status: 'exists'; existing: Charge }

/** `409 charge_existe` : la charge « à moi » du même nom, d'un autre montant, telle que l'API la rend. */
class ExistingCharge extends Error {
  override readonly name = 'ExistingCharge'
  readonly existing: Charge

  constructor(existing: Charge) {
    super('charge existante')
    this.existing = existing
  }
}

const existingOf = (error: unknown): Charge | null =>
  typeof error === 'object' && error !== null && 'existing' in error && typeof error.existing === 'object' ? (error.existing as Charge | null) : null

export const postSuggestionValidation = (id: string, charge: ChargeOfSuggestion, key: CleIdempotence): Promise<SuggestionValidation> =>
  lit(
    client
      .POST('/api/v1/budget/personal-charge-suggestions/{id}/validations', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body: charge })
      .then((result) => {
        const existing = result.response.status === 409 ? existingOf(result.error) : null
        if (existing) throw new ExistingCharge(existing)
        return result
      }),
  ).then(
    ({ suggestion, charge: added }) => ({ status: 'added', suggestion, charge: added }),
    (error: unknown) => {
      if (error instanceof ExistingCharge) return { status: 'exists', existing: error.existing }
      throw error
    },
  )

export const postSuggestionDismissal = (id: string, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/personal-charge-suggestions/{id}/dismissals', { params: { path: { id }, header: { 'Idempotency-Key': key } } }))

export type Answer = 'yes' | 'no'
/** Ce que « Oui, pour le foyer » propose de noter : la charge que le libellé évoque, le montant (positif), le jour, ma place. */
export type AdvanceDraft = components['schemas']['BrouillonDAvance']

/** « C'était pour le foyer ? » : `no` range l'opération pour soi ; `yes` n'écrit rien et rend le brouillon de l'avance. */
export const postHouseholdAnswer = (id: string, answer: Answer, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/operations/{id}/household-answers', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body: { answer } }),
  ).then(({ advance_draft: draft }) => draft)

/** « C'est ton virement vers le compte joint ? » : `yes` annonce le virement et range l'opération dessus ; `no` la range pour soi. */
export const postTransferLinkAnswer = (id: string, answer: Answer, key: CleIdempotence) =>
  lit(client.POST('/api/v1/budget/operations/{id}/transfer-link-answers', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body: { answer } }))

type Problem = components['schemas']['ProblemDetails']
type Fail = { content: { 'application/problem+json': Problem } }

/** Le bloc validé : le brouillon de « Oui », sa charge choisie, son montant au plus celui de l'opération. */
export type HouseholdAdvanceBlock = {
  charge_id: string
  kind: components['schemas']['Charge']['nature']
  amount: components['schemas']['Montant']
  incurred_on: string
}
/** L'avance notée, confirmée et retirée du prochain virement ; l'opération, rangée « pour le foyer ». */
export type HouseholdAdvance = { advance: components['schemas']['Avance']; operation: PersonalOperation }

/*
 * `POST …/household-advances` : ABSENTE DU CONTRAT (popote-api #1005, ouverte). Sa forme est celle de la PR de l'API ; quand le
 * contrat la portera, `MissingPaths` s'efface au profit de `paths`, et la route entrera dans `routes-protegees.ts`.
 */
interface MissingPaths {
  '/api/v1/budget/operations/{id}/household-advances': {
    post: {
      parameters: { path: { id: string }; header: { 'Idempotency-Key': string } }
      requestBody: { content: { 'application/json': HouseholdAdvanceBlock } }
      responses: { 201: { content: { 'application/json': HouseholdAdvance } }; 403: Fail; 404: Fail; 409: Fail; 422: Fail }
    }
  }
}

/** « Pas deux fois » (§ 9) : la charge est déjà passée sur le compte joint ce mois-ci (le jour dit), ou déjà avancée. */
export type TwiceRefusal = { status: 'deja_passee'; paid_on: string } | { status: 'deja_avancee' }
export type HouseholdAdvanceOutcome = ({ status: 'noted' } & HouseholdAdvance) | TwiceRefusal

class Twice extends Error {
  override readonly name = 'Twice'
  readonly refusal: TwiceRefusal

  constructor(refusal: TwiceRefusal) {
    super(refusal.status)
    this.refusal = refusal
  }
}

const twiceOf = (error: unknown): TwiceRefusal | null => {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null
  if (error.code === 'deja_avancee') return { status: 'deja_avancee' }
  if (error.code === 'deja_passee' && 'paid_on' in error && typeof error.paid_on === 'string') return { status: 'deja_passee', paid_on: error.paid_on }
  return null
}

/** Valide le bloc de « Oui, pour le foyer » : l'avance se note et l'opération se range d'un même geste, ou rien, « pas deux fois ». */
export const postHouseholdAdvance = (id: string, block: HouseholdAdvanceBlock, key: CleIdempotence): Promise<HouseholdAdvanceOutcome> =>
  lit(
    (client as unknown as Client<MissingPaths>)
      .POST('/api/v1/budget/operations/{id}/household-advances', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body: block })
      .then((result) => {
        const twice = result.response.status === 409 ? twiceOf(result.error) : null
        if (twice) throw new Twice(twice)
        return result
      }),
  ).then(
    (noted) => ({ status: 'noted', ...noted }),
    (error: unknown) => {
      if (error instanceof Twice) return error.refusal
      throw error
    },
  )
