// Les phrases de « Notre foyer » (spec « Entrer », § 4.5), au mot près. Hors spec, à confirmer : « Sans prénom » (un membre dont l'API ne
// rend pas le prénom, refusé par son filtre, reste nommé), la bulle de l'arrivée, et les phrases des cas que la spec ne dit pas (le lien
// perdu, le presse-papiers refusé, l'invitation terminée ou déjà acceptée entre-temps, l'invitation échue, sa propre adresse), et le retrait
// d'une personne sans prénom (« l'autre personne »). « Lien copié » s'écrit dans le bloc de suivi, à côté du geste, et non dans la bulle
// (sous le pli au téléphone) ; il dit aussi que le lien du mail ne marche plus (l'API le remplace). Les phrases de la spec qui parlent de
// l'autre au féminin (son exemple est Léa) la nomment, ou se tournent sans genre : ce peut être un homme.
export const foyer = {
  retour: 'Retour',
  titre: 'Notre foyer',
  unePlaceLibre: 'Deux places en cuisine. Une est libre.',
  auComplet: 'Le foyer est au complet.',
  estInvitee: (prenom: string) => `Invitation envoyée à ${prenom}. Je te préviens à son arrivée.`,
  lienExpire: (prenom: string) => `Le lien de ${prenom} a expiré. Renvoie-le d’un geste.`,

  lesPlaces: 'Les places du foyer',
  cEstToi: 'C’est toi',
  placeLibre: 'Place libre',
  inviter: 'Inviter',
  invitee: 'En attente',
  dansLeFoyer: 'Dans le foyer',
  sansPrenom: 'Sans prénom',

  bulleADeux: 'À deux, je pèse les barquettes pour chacun\u202f!',
  bulleJeLuiEcris: 'Je lui écris\u202f!',
  bulleOuverte: (prenom: string) => `${prenom} a ouvert le lien\u202f!`,
  bulleArrivee: (prenom: string) => `${prenom} est dans le foyer\u202f!`,

  suivi: 'Suivi de l’invitation',
  mailPartVers: 'Le mail part vers',
  demandeUnNouveauLien: (prenom: string) => `${prenom} demande un nouveau lien`,
  lancee: 'Lancée',
  ouverte: 'Ouverte',
  arrivee: 'Arrivée',
  expiree: 'Expirée',
  renvoyer: 'Renvoyer',
  renvoyerDans: (minutes: number) => `Renvoyer dans ${minutes} min`,
  renvoisEpuises: 'Plus de renvoi possible. Annule et réinvite.',
  copierLeLien: 'Copier le lien',
  lienCopie: 'Lien copié. Celui du mail ne marche plus\u202f: avec celui-ci, il faudra taper un code reçu par mail.',
  lienACopier: 'Le lien à copier',
  lienPerdu: 'Le lien ne m’est pas revenu. Demande-le encore.',
  annuler: 'Annuler',
  annulerLInvitation: (prenom: string) => `Annuler l’invitation de ${prenom}\u202f?`,
  oui: 'Oui',
  non: 'Non',
  terminee: 'Cette invitation n’est plus en cours.',
  dejaArrivee: (prenom: string) => `${prenom} est déjà dans le foyer.`,

  feuilleTitre: 'Qui cuisine avec toi\u202f?',
  sonPrenom: 'Son prénom',
  sonEmail: 'Son e-mail',
  envoyer: 'Envoyer l’invitation',
  note: 'Je lui écris de ta part. Le lien marche 7 jours, pour cette personne seulement.',
  prenomRefuse: 'Juste un prénom, sans chiffre ni symbole.',
  prenomTropLong: 'Un prénom de 30 caractères au plus.',
  dejaInvitee: 'Cette personne est déjà invitée.',
  tonAdresse: 'C’est ton adresse. Écris celle de la personne que tu invites.',
  quota: 'Trop d’invitations aujourd’hui. Réessaie demain.',
  foyerComplet: 'Le foyer a déjà ses deux places prises.',

  // Retirer l'autre personne (spec § 4.10).
  retirerDuFoyer: 'Retirer du foyer',
  retirerDuFoyerTitre: (prenom: string | null) => `Retirer ${prenom ?? 'l’autre personne'} du foyer\u202f?`,
  sessionsFermees: 'Toutes ses sessions se ferment tout de suite, et un mail l’en avertit.',
  neVoitPlus: (prenom: string | null) => [`${prenom ?? 'L’autre personne'} `, 'ne voit plus', ' le frigo, les recettes ni le budget.'] as const,
  garde30Jours: (prenom: string | null) => [`${prenom ?? 'L’autre personne'} garde `, '30 jours', ' pour télécharger ce qui lui appartient.'] as const,
  tuGardesTout: ['Tu ', 'gardes', ' tout le foyer. Ses barquettes sont à tout le monde.'],
  sesChargesPerso: ['Ses charges perso sortent du budget, les communes encore à régler passent ', 'à 100\u202f% pour toi', '.'],
  maintiensPourRetirer: (prenom: string | null) => `Maintiens pour retirer ${prenom ?? 'l’autre personne'}`,
  retraitFait: 'Retrait fait',
  nEstPlusDansLeFoyer: (prenom: string | null) => `${prenom ?? 'L’autre personne'} n’est plus dans le foyer.`,
} as const
