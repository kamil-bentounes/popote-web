import { useMutation } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'

/**
 * La connexion par le code reçu par mail. Deux routes publiques, sans clé d'idempotence (le contrat n'en demande pas : chaque demande est
 * comptée et limitée côté API) : une écriture n'est donc jamais rejouée toute seule après une panne, c'est la personne qui recommence.
 * Le code et l'adresse ne vont jamais dans l'adresse de la page, ni dans un journal, ni dans le navigateur.
 */
export const demandeUnCode = (email: string) => lit(client.POST('/api/v1/login-codes', { body: { email } }))

export interface PreuveParCode {
  email: string
  codeRequestId: string
  code: string
}

export const ouvreUneSession = ({ email, codeRequestId, code }: PreuveParCode) =>
  lit(client.POST('/api/v1/sessions', { body: { method: 'email_code', email, code_request_id: codeRequestId, code } }))

export const useDemandeDeCode = () => useMutation({ mutationFn: demandeUnCode })
export const useOuvertureParCode = () => useMutation({ mutationFn: ouvreUneSession })
