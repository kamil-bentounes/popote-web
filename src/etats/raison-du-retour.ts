import type { session } from '../textes/session'

/** Ce qui a ramené à « Entrer » (`?raison=`) : la phrase de `session` dite sous le titre. */
export type RaisonDuRetour = keyof typeof session

/** La raison lue dans l'adresse ; toute autre valeur n'en est pas une. */
export const raisonDuRetour = (valeur: unknown): RaisonDuRetour | undefined => (valeur === 'expiree' || valeur === 'fermee' ? valeur : undefined)
