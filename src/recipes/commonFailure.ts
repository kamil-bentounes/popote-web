import { TropDeDemandes } from '../api/erreurs'
import { dureeLisible } from '../etats/duree-lisible'
import { phraseDErreur } from '../etats/phrase-erreur'
import { tooFast, type Said } from '../textes/recipe-drafts'

/** Ce qu'une lecture, une invention ou une correction dit d'un refus qui n'est pas le sien : la phrase commune, ou combien attendre. */
export function commonFailure(error: Error): Said | string {
  if (error instanceof TropDeDemandes && error.code === 'trop_de_requetes') return tooFast(dureeLisible(error.retryApresS))
  return phraseDErreur(error).phrase
}
