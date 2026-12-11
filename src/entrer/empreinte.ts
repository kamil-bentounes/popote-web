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
 * Une clé a-t-elle été créée ou a-t-elle servi ici, depuis l'ouverture de la page ? Le navigateur ne le dit pas, et rien n'est écrit dans
 * le navigateur : c'est la mémoire de la page, perdue au rechargement. Elle suffit pour la porte « Content de te revoir » après une session
 * expirée, et pour ne pas reproposer l'empreinte à qui vient d'en créer une.
 */
let cleConnue = false

export const cleConnueIci = (): boolean => cleConnue
export const retiensLaCle = (): void => {
  cleConnue = true
}
/** « L'empreinte proposée » de la spec (§ 4.1) : le navigateur sait la demander, et une clé est connue ici. */
export const empreinteProposee = (capacite: CapaciteDeCle): boolean => capacite !== 'aucune' && cleConnue

/** L'API a refusé la clé de l'appareil (retirée depuis un autre) : la porte redevient celle de l'adresse. */
export const oublieLaCle = (): void => {
  cleConnue = false
}
