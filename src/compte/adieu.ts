/**
 * Le compte vient d'être supprimé dans cette page : seul cet état ouvre `/adieu`. Gardé EN MÉMOIRE seulement, comme la demande de code
 * (`entrer/demande-de-code.ts`) : une adresse tapée, une page rechargée ou un autre onglet ne disent pas « C'est supprimé » à tort.
 */
let annonce = false

export const adieuAnnonce = (): boolean => annonce
export const annonceLAdieu = (): void => {
  annonce = true
}
export const oublieLAdieu = (): void => {
  annonce = false
}
