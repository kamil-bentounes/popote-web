/** La longueur la plus grande que l'API lit (`token`, `max_length` du contrat) : au-delà, ce n'est pas un jeton. */
const LONGUEUR_MAX = 256

/**
 * Le jeton du lien d'invitation (`/invitation#<jeton>`), lu dans le fragment d'adresse. Il ne vit que dans la mémoire de ce module, comme
 * la demande de code : jamais dans le stockage du navigateur, ni dans l'adresse de la page, ni dans une clé de requête, ni dans un journal. Une
 * page rechargée l'a perdu, et l'écran le dit (« Ce lien ne marche plus ») sans rien demander à l'API.
 */
let jeton: string | undefined

export const jetonDInvitation = () => jeton

/** Retient le jeton du fragment (sans son `#`) ; un fragment vide ou trop long n'en est pas un, et efface le précédent. */
export function retiensLeJeton(fragment: string) {
  jeton = fragment.length > 0 && fragment.length <= LONGUEUR_MAX ? fragment : undefined
}

export function oublieLeJeton() {
  jeton = undefined
}
