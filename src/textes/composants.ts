/** Les mots que les composants du système disent eux-mêmes (ce que l'appelant ne fournit pas). */
export const composants = {
  placeLibre: 'Place libre',
  /** Le signe de la place libre : on peut y inviter quelqu'un. */
  signePlaceLibre: '+',
  /** Un interrupteur dont l'écriture n'a pas encore de réponse (spec « Foyer et réglages », § 15). */
  enAttente: 'En attente.',
  annuler: 'Annuler',
} as const
