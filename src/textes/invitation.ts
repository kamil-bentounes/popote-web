// Les phrases de « Rejoindre » et de la bienvenue (spec « Entrer », § 4.7 et § 4.8 ; prototype pour le découpage titre et texte), au mot près.
// Le code reçu par mail garde celles de l'écran du code (`entrer.ts`) ; les états communs restent ceux de la fondation.
export const invitation = {
  /** Sans prénom d'invitée (l'API rend `null` pour un prénom qui ne passe plus son filtre) : le salut seul. */
  salut: (prenom: string | null) => (prenom ? `Salut ${prenom}\u202f!` : 'Salut\u202f!'),
  tAttend: (hote: string) => `${hote} t’attend en cuisine.`,
  adresseVerifiee: 'Ton adresse est vérifiée',
  parLeLien: 'par le lien que tu viens d’ouvrir',
  codePart: 'Un code part vers ton adresse',
  ouTuAsRecu: 'celle où tu as reçu l’invitation',
  prenom: 'Ton prénom (tu peux le corriger)',
  // La spec ne donne pas de texte au prénom que l'API refuse (`422`) : celui-ci reprend la règle de l'API. À confirmer.
  prenomRefuse: 'Des lettres, des espaces, des tirets ou des apostrophes\u202f: 30 au plus.',
  rejoindre: 'Rejoindre le foyer',
  rienDAutre: 'Rien d’autre à taper. Ton compte se crée maintenant.',
  // La spec ne prévoit que le nouveau compte ; un compte sans foyer (parti, ou retiré) rejoint avec le sien. À confirmer.
  avecTonCompte: 'Tu rejoins le foyer avec ton compte.',
  teVoila: 'Te voilà dans le foyer\u202f!',

  lienMortTitre: 'Ce lien ne marche plus',
  // La spec dit « Rouvre-le depuis ton mail » ; mais le lien du mail est justement celui que « Copier le lien » remplace.
  lienMortTexte: 'Il a peut-être été remplacé ou annulé. Demande un nouveau lien à la personne qui te l’a envoyé.',
  lienEchuTitre: 'Ce lien a expiré',
  lienEchuTexte: (hote: string) => `Il marchait 7 jours. Demande-en un neuf\u202f: ${hote} reçoit ta demande et te le renvoie d’un geste.`,
  demanderUnNouveauLien: 'Demander un nouveau lien',
  demandeEnvoyee: (hote: string) => `Demande envoyée à ${hote}`,
  dejaUnCompte: 'J’ai déjà un compte',
  compteExistantTitre: 'Tu as déjà un compte',
  compteExistantTexte: 'Avec cette adresse. Entre, puis rouvre ce lien.',
  foyerComplet: 'Ce foyer a déjà ses deux places prises.',
  dejaDansUnFoyerTitre: 'Tu fais déjà partie d’un foyer',
  /** Sans prénom d'hôte, le foyer qu'on rejoint n'a pas de nom à dire. */
  dejaDansUnFoyerTexte: (hote: string | null) => (hote ? `Quitte-le d’abord pour rejoindre celui de ${hote}.` : 'Quitte-le d’abord pour rejoindre celui-ci.'),
  // `409 session_differente` (une session ouverte sur un autre compte que celui de l'invitation) n'a pas de texte dans la spec. À confirmer.
  autreCompteTitre: 'Ce lien n’est pas pour ce compte',
  autreCompteTexte: 'Il a été envoyé à une autre adresse que celle de ton compte.',
  retourAccueil: 'Retour à l’accueil',

  bienvenue: (prenom: string | null) => (prenom ? `Bienvenue, ${prenom}\u202f!` : 'Bienvenue\u202f!'),
  /** La phrase des objectifs : le début en gras, coupé par l'écran. */
  objectifsDebut: 'Dis-moi tes objectifs',
  objectifsFin: ' et je pèse tes barquettes pour toi.',
  entrerDansLaCuisine: 'Entrer dans la cuisine',
} as const
