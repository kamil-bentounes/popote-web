import { queryOptions, useMutation, useSuspenseQuery } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit, litVide } from '../appel'
import { client } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { paths as PrenomPaths } from '../prenom-schema'
import { optionsEcriture } from '../reprises'

/**
 * La personne connectée. Une ressource = un fichier : ses clés, ses options et ses hooks sont ici, et la clé est précise
 * (`['moi']`), de sorte qu'aucune invalidation ne touche une autre ressource. La garde de session (`routes/_connecte.tsx`)
 * s'en sert. Attention : `staleTime` n'est pas un contrôle périodique de la session. La garde (`ensureQueryData`) rend sans
 * rappeler l'API une `moi` déjà en cache, périmée ou non, jusqu'à sa collecte (5 minutes après la dernière lecture) : seule
 * une 401 vue par ailleurs, ou la déconnexion, doit vider cette clé (F21, parcours « Entrer »).
 */
export const moiOptions = queryOptions({
  queryKey: ['moi'],
  queryFn: ({ signal }) => lit(client.GET('/api/v1/me', { signal })),
  staleTime: 60_000,
})

/** Suspend jusqu'à la réponse : à appeler sous une route dont la frontière d'erreur attrape l'échec. */
export function useMoi() {
  return useSuspenseQuery(moiOptions)
}

/**
 * Supprimer son compte (`DELETE /api/v1/me`) : exige une preuve de moins de 5 minutes. Sans clé d'idempotence (le contrat n'en prend pas :
 * un second appel rend `401`, le cookie étant vidé par le premier).
 */
export const useSuppressionDuCompte = () => useMutation({ mutationFn: () => litVide(client.DELETE('/api/v1/me')) })

/**
 * Changer son prénom (`PATCH /api/v1/me`) n'est pas encore dans le contrat épinglé : ses types viennent de `prenom-schema.d.ts`, et ce
 * transtypage disparaît au `contrat:sync` qui l'apporte. L'API rend la fiche de `GET /me`.
 */
const prenomClient = client as unknown as Client<PrenomPaths>

const changeMonPrenom = ({ cle, prenom }: { cle: CleIdempotence; prenom: string }) =>
  lit(prenomClient.PATCH('/api/v1/me', { body: { display_name: prenom }, params: { header: { 'Idempotency-Key': cle } } }))

export const useChangementDePrenom = () => useMutation(optionsEcriture(changeMonPrenom))
