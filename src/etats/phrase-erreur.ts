import { ErreurApi, ErreurReseau, REFERENCE, TropDeDemandes } from '../api/erreurs'
import { erreurs, titreDeStatut } from '../textes/erreurs'
import { etats, parDefaut, problemes, problemesDeStatut } from '../textes/etats'
import { limite } from '../textes/limite'
import { estEchecDeChargementDeModule } from './chargement-module'
import { dureeLisible } from './duree-lisible'

export interface PhraseDErreur {
  /** Ce qu'on dit à la personne, en français, tiré du catalogue. */
  phrase: string
  /** Ce qu'on ajoute sous la phrase, `null` quand il n'y a rien à ajouter. */
  aide: string | null
  /** « Réessayer » peut-il servir ? Non pour une erreur qu'on ne répare pas en recommençant (`404`, `403`). */
  rejouable: boolean
  /** L'identifiant de la requête que l'API a posé (`instance`) : ce qu'on demande à la personne de nous communiquer. Absent s'il n'y en a pas, ou s'il n'a pas la forme d'un identifiant. */
  reference?: string
}

const TYPE_DE_NOTRE_DOMAINE = /^https:\/\/notre-popote\.fr\/problemes\/([a-z0-9_]{1,100})$/

/**
 * La phrase d'une erreur, jamais tirée de l'erreur elle-même : ni `message`, ni pile, ni `detail`, ni `title` du serveur (souvent en
 * anglais, parfois techniques ; amendement A2 du plan). Pour une `429` : l'attente lue dans `Retry-After`. Pour une autre erreur de
 * l'API : la phrase du catalogue du `type` (ou du `code` quand il n'y a pas de `type`), sinon celle de son statut s'il dit un refus
 * définitif, sinon celle de la classe de statut. Un `type` d'un autre domaine ne choisit rien, et une `instance` qui n'a pas la forme
 * d'un identifiant (un objet forgé) n'est pas reprise.
 */
export function phraseDErreur(erreur: unknown): PhraseDErreur {
  if (erreur instanceof ErreurApi) {
    const code = (erreur.type === undefined ? undefined : TYPE_DE_NOTRE_DOMAINE.exec(erreur.type)?.[1]) ?? erreur.code
    const probleme = (code === undefined ? undefined : problemes.get(code)) ?? problemesDeStatut.get(erreur.status)
    const reference = erreur.instance !== undefined && REFERENCE.test(erreur.instance) ? erreur.instance : undefined
    // Toute limite de l'API (`trop_de_requetes`, `limite_assistant`…) a la même réponse : l'attente qu'elle a donnée, en mots.
    if (erreur instanceof TropDeDemandes) return { phrase: limite.enUnePhrase(dureeLisible(erreur.retryApresS)), aide: null, rejouable: true, reference }
    if (probleme) return { ...probleme, reference }
    return { phrase: titreDeStatut(erreur.status), ...parDefaut, reference }
  }
  if (erreur instanceof ErreurReseau) return { phrase: erreur.nature === 'delai' ? erreurs.delai : erreurs.reseau, ...parDefaut }
  if (estEchecDeChargementDeModule(erreur)) return { phrase: etats.moduleIndisponible, ...parDefaut }
  return { phrase: erreurs.inattendu, ...parDefaut }
}
