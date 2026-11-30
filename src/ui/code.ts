/**
 * Ce que la personne a saisi ou collé, réduit aux chiffres de 0 à 9 (les chiffres arabes et pleine chasse sont refusés), puis tronqué à
 * `longueur`. L'ordre compte : « 482 913 » coupé à six caractères AVANT le nettoyage ne donnerait que « 48291 ».
 */
export function nettoieLeCode(saisie: string, longueur: number): string {
  if (!Number.isInteger(longueur) || longueur < 1) throw new RangeError(`longueur du code invalide : ${longueur}`)
  return saisie.replace(/[^0-9]/g, '').slice(0, longueur)
}
