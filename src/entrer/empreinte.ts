import { browserSupportsWebAuthn, browserSupportsWebAuthnAutofill } from '@simplewebauthn/browser'

/**
 * Ce que le navigateur sait faire d'une clé d'accès : rien, la demander par un bouton, ou la proposer dans le champ e-mail (le remplissage
 * automatique). Il ne dit jamais s'il a une clé, ni à qui elle est (hypothèse du plan, avant E3) : l'écran n'affirme donc rien sur la personne.
 */
export type CapaciteDeCle = 'aucune' | 'bouton' | 'remplissage'

export async function capaciteDuNavigateur(): Promise<CapaciteDeCle> {
  if (!browserSupportsWebAuthn()) return 'aucune'
  try {
    return (await browserSupportsWebAuthnAutofill()) ? 'remplissage' : 'bouton'
  } catch {
    return 'bouton'
  }
}

/*
 * Une clé a-t-elle été créée ou a-t-elle servi ici ? Le navigateur ne le dit pas : la porte le retient, un drapeau dans le stockage du
 * navigateur (décision du 14/12, revue E8), pour que « Content de te revoir » revienne à la réouverture de l'appli. Rien de la personne :
 * ni adresse, ni clé. La mémoire de la page double le drapeau : un stockage refusé (navigation privée, quota) ne lève pas, et la page s'en
 * souvient tant qu'elle reste ouverte.
 */
const CLE_CONNUE = 'popote:cle-connue'
let enMemoire = false

function drapeauDuNavigateur(): boolean {
  try {
    return localStorage.getItem(CLE_CONNUE) === '1'
  } catch {
    return false
  }
}

export const cleConnueIci = (): boolean => enMemoire || drapeauDuNavigateur()
export const retiensLaCle = (): void => {
  enMemoire = true
  try {
    localStorage.setItem(CLE_CONNUE, '1')
  } catch {
    // La mémoire de la page suffit jusqu'au rechargement.
  }
}
/** « L'empreinte proposée » de la spec (§ 4.1) : le navigateur sait la demander, et une clé est connue ici. */
export const empreinteProposee = (capacite: CapaciteDeCle): boolean => capacite !== 'aucune' && cleConnueIci()

/** L'API a refusé la clé de l'appareil (retirée depuis un autre), ou le compte est supprimé : la porte redevient celle de l'adresse. */
export const oublieLaCle = (): void => {
  enMemoire = false
  try {
    localStorage.removeItem(CLE_CONNUE)
  } catch {
    // Rien d'écrit, rien à effacer.
  }
}
