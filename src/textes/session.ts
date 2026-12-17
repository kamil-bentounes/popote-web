// Les phrases du retour à « Entrer » : la seule source (amendement A3 du plan). Kamil les relit sur le banc.
export const session = {
  expiree: 'Ta session a expiré. Reconnecte-toi pour continuer.',
  /**
   * Fermée depuis un autre appareil, un départ ou un retrait : l'API l'a dit (`401 session_fermee`, spec « Entrer », § 6) ; ou
   * « Me déconnecter » dans un autre onglet.
   */
  fermee: 'Cet appareil a été déconnecté. Reconnecte-toi pour continuer.',
  /** La réponse de « Supprimer mon compte » s'est perdue, et l'essai suivant l'apprend (`401 compte_supprime`, revue E8 n° 11). */
  supprime: 'Ce compte a été supprimé.',
  /** La personne a retiré, dans « Mes empreintes », la clé qui avait ouvert la session de cet appareil (vérification monde-foyer). */
  retiree: 'Empreinte retirée. Reconnecte-toi avec un code.',
} as const
