import { ErreurApi, ErreurReseau } from '../api/erreurs'

/**
 * La réponse n'a pas dit d'erreur : pas de réponse, un amont absent après les reprises, un premier envoi qui tourne encore, un corps
 * illisible. Le serveur a pu écrire : seul P1 le dira. « Refusé » est réservé à une erreur rendue par le serveur.
 */
export const isUncertain = (error: Error) =>
  error instanceof ErreurReseau ||
  (error instanceof ErreurApi && (error.status < 400 || [502, 503, 504].includes(error.status) || error.code === 'requete_en_cours'))
