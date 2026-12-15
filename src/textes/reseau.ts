// Les phrases de la perte de réseau : la seule source (amendement A3 du plan). Kamil les relit sur le banc.
export const reseau = {
  horsLigne: 'Tu n’as plus de réseau. Popote reprend toute seule quand il revient.',
  /** Sur l'écran de cuisine (spec du monde Cuisiner, § 19) : il continue sans réseau, mais rien ne sonne écran verrouillé. */
  enCuisine: {
    coupe: 'Pas de réseau.',
    suite: ' Je continue ici\u202f; garde l’écran allumé. ',
    alarme: 'Écran verrouillé, aucune alarme ne sonne sans réseau.',
  },
} as const
