// Une adresse qui a un « @ » et un point après, sans espace : le serveur juge le reste. Le contrôle du navigateur (`type="email"`) est éteint
// (`noValidate`) par chaque formulaire : son message est en anglais ou tronqué, le nôtre est celui de la spec.
const FORME_D_ADRESSE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const ADRESSE_MAX = 254

/** L'adresse (déjà sans espaces autour) a-t-elle la forme d'un e-mail, dans la longueur que l'API accepte ? */
export const estUneAdresse = (adresse: string): boolean => adresse.length <= ADRESSE_MAX && FORME_D_ADRESSE.test(adresse)
