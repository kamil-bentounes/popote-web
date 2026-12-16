import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

export type BankProposal = components['schemas']['BanqueProposee']
export type BankChosen = components['schemas']['BanqueChoisie']
/** Ce que l'accès permettra (D33) : les phrases sont celles de l'écran, les nombres ceux de l'API. */
export type Disclosure = components['schemas']['Annonce']
export type AuthorizationStarted = components['schemas']['AccordDemarre']
export type ReturnOutcome = components['schemas']['RetourRendu']['outcome']
export type BankAccount = components['schemas']['CompteDuConsentement']
export type BankConnection = components['schemas']['ConnexionBancaire']
export type Reading = components['schemas']['LectureRendue']
/** Le compte joint du foyer, ou un compte perso de son titulaire (§ 11.6). */
export type AccountUse = BankConnection['account_use']

/** Combien de banques montre la première liste, avant « Toutes les banques » (capture 16). */
export const COMMON_BANKS = 4
const ALL_BANKS = 100

/**
 * Les banques, ou les caisses d'un groupe (`group`), page à page. Sans recherche, la première liste n'en montre que quelques-unes,
 * les plus courantes selon l'API ; « Toutes les banques » (`all`) demande la liste entière.
 */
export const banksOptions = ({ query, group, all }: { query: string; group: string | null; all: boolean }) => {
  const limit = all || query !== '' || group !== null ? ALL_BANKS : COMMON_BANKS
  return infiniteQueryOptions({
    queryKey: ['budget', 'banks', { query, group, limit }],
    queryFn: ({ signal, pageParam }) =>
      lit(
        client.GET('/api/v1/budget/banks', {
          params: { query: { ...(query === '' ? {} : { query }), ...(group === null ? {} : { group }), limit, ...(pageParam === null ? {} : { cursor: pageParam }) } },
          signal,
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    // La liste change peu (l'API la garde 24 h) : la relire à chaque lettre retapée ne sert à rien.
    staleTime: 5 * 60_000,
  })
}

/**
 * Pourquoi aller chez la banque : brancher une banque choisie (`new`), ou remplacer un consentement (`supersedes`), le sien
 * (`renew`) ou le joint de l'autre membre (`take_over`) ; la banque est alors celle du consentement remplacé.
 */
export type AuthorizationPurpose =
  | { purpose: 'new'; aspsp: BankChosen }
  | { purpose: 'renew' | 'take_over'; supersedes: string }
  | { purpose: 'change_bank'; aspsp: BankChosen; supersedes: string }

export const startAuthorization = (id: string, use: AccountUse, purpose: AuthorizationPurpose, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/bank-authorizations', {
      params: { header: { 'Idempotency-Key': key } },
      body: { id, account_use: use, ...purpose },
    }),
  )

/** Le jeton de la demande d'accord tel que l'API le forme (`<uuid>.<secret>`) : rien d'autre ne part. */
const TOKEN = /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/
export const isReturnToken = (value: unknown): value is string => typeof value === 'string' && TOKEN.test(value)

/**
 * Échange le jeton du retour (route publique, sans session). C'est l'API qui dit l'issue ; un jeton inconnu, rejoué, périmé ou
 * d'un autre rend `404`. Sans en-tête `Referer` : l'adresse de la page porte encore le jeton à ce moment.
 */
export const returnFromBank = (body: { state: string; code?: string; error?: string }) =>
  lit(client.POST('/api/v1/budget/bank-authorizations/returns', { body, referrerPolicy: 'no-referrer' }))

// Lu, en lecture, en panne ou arrêté ; pas une candidate dont le compte reste à choisir.
const IN_PLACE: ReadonlySet<BankConnection['state']> = new Set(['reading', 'connected', 'unreachable', 'expired'])

/** Un accès en place : il se renouvelle, se reprend ou se débranche. */
export const isInPlace = (connection: BankConnection) => IN_PLACE.has(connection.state)

export const bankConnectionsOptions = queryOptions({
  queryKey: ['budget', 'bank-connections'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/bank-connections', { signal })),
})

export const fetchFreshBankConnections = (queryClient: QueryClient) => queryClient.fetchQuery({ ...bankConnectionsOptions, staleTime: 0 })

/** Débranche un consentement, à la version lue : l'API refuse (`412`) celui qui a changé depuis. Rejouer un débranchement fait rend `204`. */
export const disconnect = (connection: Pick<BankConnection, 'id' | 'version'>) =>
  litVide(
    client.DELETE('/api/v1/budget/bank-connections/{id}', {
      params: { path: { id: connection.id }, header: { 'If-Match': `"v${connection.version}"` } },
    }),
  )

const CONFIRMATION = { joint: 'confirm_joint', personal: 'confirm_personal' } as const

/**
 * Les comptes choisis, confirmés par la personne (« C'est bien votre compte joint ? », « C'est bien ton compte perso ? ») :
 * `confirmation` dit à l'API laquelle elle a vue. Un seul pour le joint, un ou plusieurs pour un perso.
 */
export const chooseAccounts = (connection: Pick<BankConnection, 'id' | 'version' | 'account_use'>, accountIds: readonly string[]) =>
  lit(
    client.PUT('/api/v1/budget/bank-connections/{id}/accounts', {
      params: { path: { id: connection.id }, header: { 'If-Match': `"v${connection.version}"` } },
      body: { account_ids: [...accountIds], confirmation: CONFIRMATION[connection.account_use] },
    }),
  )

/** L'`id` tiré par l'écran fait l'idempotence : le même `id` rend la même lecture. */
export const startReading = (body: { id: string; connection_id: string; account_id: string | null }) => lit(client.POST('/api/v1/budget/bank-readings', { body }))

export const readingOptions = (id: string) =>
  queryOptions({
    queryKey: ['budget', 'bank-readings', id],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/bank-readings/{reading_id}', { params: { path: { reading_id: id } }, signal })),
  })

/**
 * L'adresse de la banque est-elle en `https` ? Seule l'API la donne ; l'écran refuse tout le reste (`http:`, `javascript:`, un
 * chemin relatif, une adresse mal formée) plutôt que d'y envoyer la personne.
 */
export function isHttpsAddress(address: unknown): address is string {
  if (typeof address !== 'string') return false
  try {
    return new URL(address).protocol === 'https:'
  } catch {
    return false
  }
}
