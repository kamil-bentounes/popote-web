import { queryOptions, useMutation, useSuspenseQuery } from '@tanstack/react-query'
import type { components } from '../schema'
import { lit, litVide } from '../appel'
import { client } from '../client'

/*
 * Les appareils de la personne : ses sessions (spec « Entrer », § 4.9). Les fermetures n'ont pas de clé d'idempotence (le contrat n'en
 * demande pas) : fermer une session déjà fermée est sans effet, et l'appelant n'en lance qu'une à la fois.
 */

export type Appareil = components['schemas']['Appareil']

/** La page la plus grande que l'API rend : une personne a peu d'appareils, une page suffit presque toujours. */
const PAR_PAGE = 100

export const appareilsOptions = queryOptions({
  queryKey: ['appareils'],
  queryFn: async ({ signal }) => {
    const appareils: Appareil[] = []
    let cursor: string | undefined
    do {
      const page = await lit(client.GET('/api/v1/me/sessions', { params: { query: { limit: PAR_PAGE, cursor } }, signal }))
      appareils.push(...page.items)
      cursor = page.next_cursor ?? undefined
    } while (cursor !== undefined)
    return appareils
  },
})

export const useAppareils = () => useSuspenseQuery(appareilsOptions)

/** `current` ferme la session de cette page : l'API vide son cookie. */
const fermeLaSession = (id: string) => litVide(client.DELETE('/api/v1/me/sessions/{id}', { params: { path: { id } } }))

const fermeLesAutres = () => litVide(client.DELETE('/api/v1/me/sessions', { params: { query: { scope: 'others' } } }))

export const useDeconnexionDUnAppareil = () => useMutation({ mutationFn: fermeLaSession })

export const useDeconnexionDesAutres = () => useMutation({ mutationFn: fermeLesAutres })

export const useDeconnexion = () => useMutation({ mutationFn: () => fermeLaSession('current') })
