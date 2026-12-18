// Les phrases de « Mon compte » (spec « Entrer », § 4.9 ; prototype pour les noms d'appareils et les dates), au mot près.
// La spec ne donne que deux noms d'exemple (« Ce téléphone », « Chrome sur Windows ») : les autres en suivent la forme. À confirmer.
const pluriels = new Intl.PluralRules('fr')

export const compte = {
  titre: 'Mon compte',
  retour: 'Retour à l’accueil',

  // « Modifier » est de la spec (§ 4.9) ; la feuille et l'annonce n'y sont pas, la règle du prénom est celle de l'invitation. À confirmer.
  modifier: 'Modifier',
  modifierTonPrenom: 'Modifier ton prénom',
  tonPrenom: 'Ton prénom',
  prenomRefuse: 'Au moins une lettre, et seulement des lettres, des espaces, des tirets ou des apostrophes\u202f: 30 au plus.',
  prenomChange: (prenom: string) => `Ton prénom est maintenant ${prenom}.`,

  mesAppareils: 'Mes appareils',
  ici: 'ici',
  ceTelephone: 'Ce téléphone',
  cetOrdinateur: 'Cet ordinateur',
  cetAppareil: 'Cet appareil',
  navigateurs: { chrome: 'Chrome', firefox: 'Firefox', safari: 'Safari', edge: 'Edge', autre: 'Un navigateur' },
  systemes: { windows: 'Windows', macos: 'Mac', linux: 'Linux', android: 'Android', ios: 'iPhone', autre: 'un appareil inconnu' },
  surSysteme: (navigateur: string, systeme: string) => `${navigateur} sur ${systeme}`,
  empreinteActivee: 'empreinte activée',
  aujourdhui: (heure: string) => `aujourd’hui à ${heure}`,
  hier: (heure: string) => `hier à ${heure}`,
  /** Deux jours au moins : toujours au pluriel. */
  ilYA: (jours: number) => `il y a ${jours} jours`,
  // Insécables : « 11 h » et « 53 » ne se séparent jamais d'une ligne à l'autre.
  heure: (heures: number, minutes: number) => `${heures}\u00a0h\u00a0${String(minutes).padStart(2, '0')}`,

  deconnecter: 'Déconnecter',
  /**
   * Le nom du bouton d'une ligne : son texte (il ouvre le nom, WCAG 2.5.3), l'appareil, puis sa ligne d'activité, qui seule distingue deux
   * « Chrome sur Linux » dans la liste des boutons d'un lecteur d'écran.
   */
  deconnecterLAppareil: (appareil: string, detail: string) => `Déconnecter ${appareil}, ${detail}`,
  estDeconnecte: (appareil: string) => `${appareil} est déconnecté.`,
  deconnecterLesAutres: 'Déconnecter tous les autres',
  // La spec ne dit rien après « Déconnecter tous les autres » : cette phrase reprend la forme de la ligne seule. À confirmer.
  autresDeconnectes: 'Tes autres appareils sont déconnectés.',
  meDeconnecter: 'Me déconnecter',
  telechargerMesDonnees: 'Télécharger mes données',
  // Pas dans la spec : la fin du téléchargement. À confirmer.
  donneesTelechargees: 'Tes données sont téléchargées.',

  // « Mes empreintes » (spec § 4.9) : le titre, « Renommer », « Retirer », la phrase sans clé et « En ajouter une » sont de la spec. Les
  // autres phrases (le détail d'une ligne, les annonces, la feuille du nom, les refus) n'y sont pas : elles suivent la forme des appareils.
  // À confirmer.
  mesEmpreintes: 'Mes empreintes',
  aucuneEmpreinte: 'Aucune empreinte sur tes appareils.',
  enAjouterUne: 'En ajouter une',
  renommer: 'Renommer',
  retirer: 'Retirer',
  renommerLEmpreinte: (nom: string) => `Renommer ${nom}`,
  retirerLEmpreinte: (nom: string) => `Retirer ${nom}`,
  utilisee: (quand: string) => `utilisée ${quand}`,
  pasEncoreUtilisee: 'pas encore utilisée',
  // Pas dans la spec : la retirer ferme la session de cet appareil, la ligne le dit avant. À confirmer.
  ouvreCetteSession: 'Elle a ouvert ta session ici\u202f: la retirer te déconnecte de cet appareil.',
  estRetiree: (nom: string) => `Empreinte retirée\u202f: ${nom}.`,
  empreinteAjoutee: 'L’empreinte est ajoutée.',
  estRenommee: (nom: string) => `L’empreinte s’appelle maintenant ${nom}.`,
  nomDeLEmpreinte: 'Son nom',
  nomInvalide: 'Entre 1 et 40 caractères.',
  enregistrer: 'Enregistrer',
  dejaEnregistree: 'Cette empreinte est déjà dans la liste.',
  tropDEmpreintes: 'Dix empreintes, c’est le maximum\u202f: retires-en une d’abord.',
  preuveDemandee: 'Ce geste demande de prouver que c’est toi. Fais-le, puis recommence.',
  preuvePuisReprise: 'Ce geste demande de prouver que c’est toi. Fais-le\u202f: il reprendra tout seul.',
  // La preuve récente (spec § 5) ; la feuille du code reprend les phrases du code de « Entrer » (`entrer.codeLibelle`…).
  prouveQueCEstToi: 'Prouve que c’est toi',
  cEstBienToi: 'C’est bien toi',
  unCodePartVers: (email: string) => `Un code part vers ${email}`,
  // Le contrat permet un compte sans adresse ; la spec n'en dit rien. À confirmer.
  tonAdresse: 'ton adresse',

  // Supprimer son compte, puis l'adieu (spec § 4.10). Une ligne d'effet : le début, le mot en gras, la fin.
  supprimerMonCompte: 'Supprimer mon compte',
  supprimerTonCompte: 'Supprimer ton compte',
  tesDonnees: ['Ton prénom, ton e-mail, tes objectifs et tes repas notés ', 'disparaissent', '.'],
  tesCharges: ['Tes charges perso ', 'disparaissent', '. Ce qui est déjà réglé reste partagé.'],
  // Dans un foyer à deux, la spec nomme l'autre et écrit pour la personne responsable : si c'est l'autre, elle l'est déjà, et « devient
  // responsable du foyer » tombe (comme pour quitter). À confirmer.
  autreGarde: (autre: string | null) => [`${autre ?? 'L’autre personne'} `, 'garde', ' le frigo, les recettes et les mois déjà clôturés.'] as const,
  autrePaie: (autre: string | null, devientResponsable: boolean) =>
    devientResponsable
      ? ([`${autre ?? 'L’autre personne'} `, 'devient responsable', ' du foyer, et paie les charges communes encore à régler en entier.'] as const)
      : ([`${autre ?? 'L’autre personne'} paie les charges communes `, 'encore à régler', ' en entier.'] as const),
  autreRecoitUnMail: (autre: string | null) => [`${autre ?? 'L’autre personne'} `, 'reçoit un mail', '.'] as const,
  // Seule dans le foyer. La ligne de l'invitation ne vient que si une invitation attend vraiment. À confirmer.
  leFoyerDisparait: ['Le foyer entier ', 'disparaît', '\u202f: frigo, recettes, budget.'],
  lInvitationSEteint: ['L’invitation en attente ', 's’éteint', '.'],
  maintiensPourSupprimer: 'Maintiens pour supprimer',
  supprime: 'Supprimé',
  gardeLeDoigt: 'Garde le doigt dessus 2 secondes.',
  // Pas dans la spec, qui n'écrit que la note du téléphone : la souris et le clavier maintiennent autrement. À confirmer.
  gardeLeClic: 'Maintiens le clic ou la touche Espace 2 secondes.',
  finalementJeReste: 'Finalement, je reste',
  // Pas dans la spec : la preuve a expiré entre son geste et le maintien. À confirmer.
  preuveExpiree: 'Ta preuve a plus de 5 minutes\u202f: prouve encore que c’est toi.',
  cEstSupprime: 'C’est supprimé',
  merci: 'Merci d’avoir cuisiné avec moi. Si tu reviens un jour, il te faudra une nouvelle invitation.',
  fermer: 'Fermer',
  // Le retour des écrans de départ (prototype) : il mène tantôt à « Mon compte », tantôt à « Tu pars ? ».
  retourEnArriere: 'Retour',

  // Partir, quitter le foyer, puis « sans foyer » (spec § 4.10). Sans prénom (l'API le dit nul quand il est vide), « l'autre personne ».
  quitterPopote: 'Quitter Popote',
  tuPars: 'Tu pars\u202f?',
  dansLesDeuxCas: (autre: string | null) => `Dans les deux cas, ${autre ?? 'l’autre personne'} garde le foyer, le frigo et les recettes.`,
  seuleDansLeFoyer: 'Personne d’autre dans le foyer\u202f: il disparaît avec toi.',
  quitterLeFoyer: 'Quitter le foyer',
  quitterLeFoyerDetail: 'Ton compte reste 30 jours, le temps de télécharger tes données ou de rejoindre un autre foyer. Puis il s’efface.',
  supprimerMonCompteDetail: 'Tout ce qui est à toi disparaît tout de suite. Pas de retour possible.',
  telechargerDAbord: 'Télécharger mes données d’abord',
  tuNeVoisPlus: ['Tu ', 'ne vois plus', ' le frigo, les recettes ni le budget.'],
  // Le départ efface le profil, donc les objectifs et les repas notés ; un retour efface aussi la copie du départ.
  tesObjectifsEtRepas: ['Tes objectifs et tes repas notés ', 'disparaissent', ', même si tu reviens.'],
  tonCompteReste: ['Ton compte reste ', '30 jours', ', puis s’efface.'],
  // La spec écrit pour la personne responsable : si c'est l'autre, elle l'est déjà, et « en devient responsable » tombe. À confirmer.
  autreGardeTout: (autre: string | null, devientResponsable: boolean) =>
    [`${autre ?? 'L’autre personne'} `, 'garde', devientResponsable ? ' tout le foyer et en devient responsable.' : ' tout le foyer.'] as const,
  autrePaieTout: (autre: string | null) => [`${autre ?? 'L’autre personne'} paie en entier les charges communes `, 'encore à régler', '.'] as const,
  maintiensPourQuitter: 'Maintiens pour quitter',
  tuAsQuitteLeFoyer: 'Tu as quitté le foyer',
  tuNEsPlusDansLeFoyer: 'Tu n’es plus dans le foyer',
  // Sans départ connu (l'API ne dit ni quand ni pourquoi), la page n'a que son titre. Pas dans la spec. À confirmer.
  tuNAsPasDeFoyer: 'Tu n’as pas de foyer',
  encoreNJours: (jours: number) => `Encore ${jours} ${pluriels.select(jours) === 'one' ? 'jour' : 'jours'}`,
  depuisRetiree: (depuis: string, autre: string | null, efface: string) =>
    autre === null
      ? `Depuis le ${depuis}. Ton compte s’efface tout seul le ${efface}.`
      : `Depuis le ${depuis}, à la demande de ${autre}. Ton compte s’efface tout seul le ${efface}.`,
  depuisPartie: (depuis: string, autre: string | null, efface: string) =>
    autre === null
      ? `Depuis le ${depuis}. Ton compte s’efface tout seul le ${efface}.`
      : `Depuis le ${depuis}. ${autre} le garde. Ton compte s’efface tout seul le ${efface}.`,
  nouvelleInvitation: 'J’ai une nouvelle invitation',
  ouvreLeLien: 'Ouvre le lien reçu par mail, sur cet appareil.',
  supprimerMaintenant: 'Supprimer mon compte maintenant',
} as const
