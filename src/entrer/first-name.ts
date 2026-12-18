// La limite de l'API (`prenom_valide`), qu'elle compte en caractères après NFC et sans les espaces autour ; elle seule juge le reste
// (lettres, espaces, tirets, apostrophes). Le champ ne coupe pas à la limite (`maxLength`) : un prénom collé, coupé sans rien dire,
// partirait faux.
const FIRST_NAME_MAX = 30

/** Le prénom tapé ou collé dépasse-t-il ce que l'API accepte ? */
export const isFirstNameTooLong = (firstName: string): boolean => Array.from(firstName.normalize('NFC').trim()).length > FIRST_NAME_MAX
