import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'

/** Les trois dernières nouveautés au plus, la plus récente d'abord ; `api_version` est celle de l'API, que l'écran ne montre pas. */
export const aboutOptions = queryOptions({
  queryKey: ['a-propos'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/about', { signal })),
})
