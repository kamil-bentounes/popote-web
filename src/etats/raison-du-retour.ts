import { session } from '../textes/session'

/** Ce qui a ramené à « Entrer » (`?raison=`) : la phrase de `session` dite sous le titre. */
export type RaisonDuRetour = keyof typeof session

/** La raison lue dans l'adresse ; toute autre valeur n'en est pas une. */
export const raisonDuRetour = (valeur: unknown): RaisonDuRetour | undefined =>
  typeof valeur === 'string' && Object.hasOwn(session, valeur) ? (valeur as RaisonDuRetour) : undefined

/** La raison que dit le code d'une `401` de l'API ; les autres codes (`pas_de_session`…) n'en disent aucune. */
export function raisonDuCode(code: string | null | undefined): RaisonDuRetour | undefined {
  if (code === 'session_fermee') return 'fermee'
  if (code === 'compte_supprime') return 'supprime'
  return undefined
}
