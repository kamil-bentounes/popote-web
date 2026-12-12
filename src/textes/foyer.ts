// Les phrases de « Notre foyer » (spec « Entrer », § 4.5), au mot près. « Sans prénom » n'est pas dans la spec : un membre dont l'API ne rend
// pas le prénom (refusé par son filtre) reste nommé. À confirmer.
export const foyer = {
  retour: 'Retour',
  titre: 'Notre foyer',
  unePlaceLibre: 'Deux places en cuisine. Une est libre.',
  auComplet: 'Le foyer est au complet.',
  estInvitee: (prenom: string) => `${prenom} est invitée. Je te préviens quand elle arrive.`,

  lesPlaces: 'Les places du foyer',
  cEstToi: 'C’est toi',
  placeLibre: 'Place libre',
  inviter: 'Inviter',
  invitee: 'Invitée',
  dansLeFoyer: 'Dans le foyer',
  sansPrenom: 'Sans prénom',

  bulleADeux: 'À deux, je pèse les barquettes pour chacun !',
  bulleJeLuiEcris: 'Je lui écris !',

  feuilleTitre: 'Qui cuisine avec toi ?',
  sonPrenom: 'Son prénom',
  sonEmail: 'Son e-mail',
  envoyer: 'Envoyer l’invitation',
  note: 'Je lui écris de ta part. Le lien marche 7 jours, pour elle seulement.',
  prenomRefuse: 'Juste un prénom, sans chiffre ni symbole.',
  dejaInvitee: 'Cette personne est déjà invitée.',
  quota: 'Trop d’invitations aujourd’hui. Réessaie demain.',
  foyerComplet: 'Le foyer a déjà ses deux places prises.',
} as const
