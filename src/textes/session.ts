// Les phrases du retour à « Entrer » : la seule source (amendement A3 du plan). Kamil les relit sur le banc.
export const session = {
  expiree: 'Ta session a expiré. Reconnecte-toi pour continuer.',
  /** Fermée depuis un autre appareil, un départ ou un retrait : l'API l'a dit (`401 session_fermee`, spec « Entrer », § 6). */
  fermee: 'Cet appareil a été déconnecté. Reconnecte-toi pour continuer.',
} as const
