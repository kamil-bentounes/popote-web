import { ErreurApi, ErreurReseau } from '../api/erreurs'
import { erreurs, titreDeStatut } from '../textes/erreurs'
import { etats, problemes } from '../textes/etats'
import { estEchecDeChargementDeModule } from './chargement-module'

export interface PhraseDErreur {
  /** Ce qu'on dit à la personne, en français, tiré du catalogue. */
  phrase: string
  /** L'identifiant de la requête que l'API a posé (`instance`) : ce qu'on lui demande de nous communiquer. Absent s'il n'y en a pas. */
  reference?: string
}

const TYPE_DE_NOTRE_DOMAINE = /^https:\/\/notre-popote\.fr\/problemes\/([a-z0-9_]{1,100})$/

/**
 * La phrase d'une erreur, jamais tirée de l'erreur elle-même : ni `message`, ni pile, ni `detail`, ni `title` du serveur (souvent en
 * anglais, parfois techniques ; amendement A2 du plan). Pour une erreur de l'API : la phrase du catalogue du `type` (ou du `code`
 * quand il n'y a pas de `type`), sinon celle de la classe de statut. Un `type` d'un autre domaine ne choisit rien.
 */
export function phraseDErreur(erreur: unknown): PhraseDErreur {
  if (erreur instanceof ErreurApi) {
    const code = (erreur.type === undefined ? undefined : TYPE_DE_NOTRE_DOMAINE.exec(erreur.type)?.[1]) ?? erreur.code
    return { phrase: (code === undefined ? undefined : problemes.get(code)) ?? titreDeStatut(erreur.status), reference: erreur.instance }
  }
  if (erreur instanceof ErreurReseau) return { phrase: erreur.nature === 'delai' ? erreurs.delai : erreurs.reseau }
  if (estEchecDeChargementDeModule(erreur)) return { phrase: etats.moduleIndisponible }
  return { phrase: erreurs.inattendu }
}
