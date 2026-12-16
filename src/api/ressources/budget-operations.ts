import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Les opérations à ranger (B7) et leur correction après coup (B14). Sans `scope`, l'API rend le compte joint et MON compte perso
 * (spec du monde Budget, § 8.1) ; le perso de l'autre ne se lit qu'en le demandant, en lecture seule, et cet écran ne le demande pas.
 */

export type Operation = components['schemas']['Operation']
export type Label = components['schemas']['Etiquette']
export type LabelKind = Label['kind']
/** Une étiquette qui se choisit : jamais « Pour le foyer », que seul le bloc d'avance né de l'opération pose. */
export type ChosenLabel = components['schemas']['EtiquettePossible']
export type LabelChange = components['schemas']['EtiquettePosee']
export type RetainedRule = components['schemas']['RegleRetenue']
type Page = components['schemas']['Page_Operation_']

export interface OperationList {
  /** Le compte joint, la plus récente en haut. */
  household: Operation[]
  /** « Mon compte » : les opérations de mon compte perso. Vide tant qu'aucun n'est branché. */
  personal: Operation[]
}

const PAGE = 100
// « Tout valider » envoie la liste montrée, 500 opérations au plus (`OperationsAValider`) : la lecture s'arrête là.
const MAX_PAGES = 5

/** Le perso d'un autre ne se montre jamais ici, même si une réponse le glissait : on ne range que ce qui est à soi. */
function split(items: readonly Operation[]): OperationList {
  return {
    household: items.filter((one) => one.scope === 'household'),
    personal: items.filter((one) => one.scope === 'personal' && one.owner?.is_me === true),
  }
}

async function readToSort(signal: AbortSignal): Promise<OperationList> {
  const items: Operation[] = []
  let cursor: string | null = null
  for (let read = 0; read < MAX_PAGES; read += 1) {
    const query = { status: 'to_sort', limit: PAGE, ...(cursor === null ? {} : { cursor }) } as const
    // Annoté : le type de la page dépend de `cursor`, que la boucle réécrit.
    const page: Page = await lit(client.GET('/api/v1/budget/operations', { params: { query }, signal }))
    items.push(...page.items)
    cursor = page.next_cursor
    if (cursor === null) break
  }
  return split(items)
}

export const toSortOptions = queryOptions({
  queryKey: ['budget', 'operations', 'to_sort'],
  queryFn: ({ signal }) => readToSort(signal),
})

/**
 * Les dernières opérations validées du compte joint et de mon compte perso, dans le mois ouvert du budget (« Les dernières
 * opérations ») : celles qu'on corrige encore. Une page de cent suffit, la plus récente en haut.
 */
export const validatedOptions = (month: string) =>
  queryOptions({
    queryKey: ['budget', 'operations', 'validated', month],
    queryFn: async ({ signal }): Promise<OperationList> => {
      const page = await lit(client.GET('/api/v1/budget/operations', { params: { query: { status: 'validated', month, limit: PAGE } }, signal }))
      return split(page.items)
    },
  })

/**
 * Les étiquettes possibles d'une opération, déjà filtrées par l'API (son sens, son compte) ; lues à l'ouverture, gardées cinq minutes :
 * hors ligne, des choix déjà lus s'ouvrent encore et la correction attend le réseau.
 */
export const choicesOptions = (operationId: string) =>
  queryOptions({
    queryKey: ['budget', 'operations', 'choices', operationId],
    queryFn: ({ signal }) => lit(client.GET('/api/v1/budget/label-choices', { params: { query: { operation_id: operationId } }, signal })),
    staleTime: 5 * 60_000,
  })

/** Sans suspendre : l'écran pose son en-tête avant la réponse ; seule une PREMIÈRE lecture en panne remonte à la frontière d'erreur. */
export const useToSort = () => useQuery({ ...toSortOptions, throwOnError: (_error, query) => query.state.data === undefined })

// Une panne de la liste des validées ne prend pas l'écran : la section ne se montre pas.
export const useValidated = (month: string) => useQuery(validatedOptions(month))

/** Une correction refusée parce que l'opération a changé depuis sa lecture (`412`) : l'API rend l'opération à jour. */
export class StaleOperation extends Error {
  override readonly name = 'StaleOperation'
  readonly current: Operation

  constructor(current: Operation) {
    super('opération périmée')
    this.current = current
  }
}

function currentOf(error: unknown): Operation | undefined {
  if (typeof error !== 'object' || error === null || !('current' in error)) return undefined
  return typeof error.current === 'object' && error.current !== null ? (error.current as Operation) : undefined
}

export const patchLabel = async (operation: Pick<Operation, 'id' | 'version'>, label: ChosenLabel, rememberRule: boolean, key: CleIdempotence) =>
  lit(
    client
      .PATCH('/api/v1/budget/operations/{id}', {
        params: { path: { id: operation.id }, header: { 'If-Match': `"v${operation.version}"`, 'Idempotency-Key': key } },
        body: { label: { kind: label.kind, charge_id: label.charge_id, seat_id: label.seat_id }, remember_rule: rememberRule },
      })
      .then((result) => {
        const current = result.response.status === 412 ? currentOf(result.error) : undefined
        if (current) throw new StaleOperation(current)
        return result
      }),
  )

export const postValidations = (operations: readonly Pick<Operation, 'id' | 'version'>[], key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/budget/operation-validations', {
      params: { header: { 'Idempotency-Key': key } },
      body: { operations: operations.map(({ id, version }) => ({ id, version })) },
    }),
  )

/** Relit sans se fier au cache : après une écriture sans réponse, c'est la liste qui dit ce qui est noté. */
export const fetchFreshToSort = (queryClient: QueryClient) => queryClient.fetchQuery({ ...toSortOptions, staleTime: 0 })
