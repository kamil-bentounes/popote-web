import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client } from '../client'
import type { components as costComponents, paths as costPaths } from '../cooking-cost-schema'

/*
 * Ce que la session coûte (spec du monde Cuisiner, § 13) : les courses par part, par la banque.
 * Ces routes ont leurs types dans `cooking-cost-schema.d.ts` et passent par `pendingClient` : elles ne sont pas encore dans le contrat
 * épinglé ; ce transtypage disparaît au `contrat:sync` qui les apporte.
 */
const pendingClient = client as unknown as Client<costPaths>

type Schemas = costComponents['schemas']
export type SessionCost = Schemas['SessionCost']

/**
 * Les courses par part d'une session : nulles tant qu'aucune opération de la banque ne lui est rattachée. Sous la clé de la session :
 * la relire la relit aussi.
 */
export const costOptions = (id: string) =>
  queryOptions({
    queryKey: ['cuisiner', 'session', id, 'cout'],
    queryFn: ({ signal }) => lit(pendingClient.GET('/api/v1/cooking-sessions/{id}/cost', { params: { path: { id } }, signal })),
  })
