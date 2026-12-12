import { infiniteQueryOptions, type QueryClient } from '@tanstack/react-query'
import { lit, litVide } from '../appel'
import { client } from '../client'
import { ErreurApi } from '../erreurs'
import type { components } from '../schema'

export type LabelRule = components['schemas']['RegleRetenue']
export type LabelRuleTarget = components['schemas']['CibleDeRegle']

// Le plus que l'API rend d'un coup : un foyer en a rarement plus, et la ligne des réglages les compte sur ce qui est lu.
export const LABEL_RULES_PAGE = 100

/** Ce que le classement a retenu (spec du monde Budget, § 12), la plus récente d'abord. Sous `['budget']` : relue avec le reste. */
export const labelRulesOptions = infiniteQueryOptions({
  queryKey: ['budget', 'label-rules'],
  queryFn: ({ pageParam, signal }) =>
    lit(client.GET('/api/v1/budget/label-rules', { params: { query: pageParam === null ? { limit: LABEL_RULES_PAGE } : { limit: LABEL_RULES_PAGE, cursor: pageParam } }, signal })),
  initialPageParam: null as string | null,
  getNextPageParam: (page) => page.next_cursor,
})

/** Relit toutes les pages déjà lues, sans se fier au cache : après un retrait sans réponse, c'est elle qui dit s'il est passé. */
export const fetchFreshLabelRules = (queryClient: QueryClient) => queryClient.fetchInfiniteQuery({ ...labelRulesOptions, staleTime: 0 })

/** Le classement ne reconnaîtra plus ce libellé. Une règle déjà retirée (`404 regle_introuvable`, un retrait rejoué) l'est pour de bon. */
export const deleteLabelRule = (id: string) =>
  litVide(client.DELETE('/api/v1/budget/label-rules/{regle_id}', { params: { path: { regle_id: id } } })).catch((error: unknown) => {
    if (error instanceof ErreurApi && error.code === 'regle_introuvable') return
    throw error
  })
