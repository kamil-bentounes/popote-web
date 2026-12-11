// Les phrases de « Mon compte » (spec « Entrer », § 4.9 ; prototype pour les noms d'appareils et les dates), au mot près.
// La spec ne donne que deux noms d'exemple (« Ce téléphone », « Chrome sur Windows ») : les autres en suivent la forme. À confirmer.
export const compte = {
  titre: 'Mon compte',
  retour: 'Retour à l’accueil',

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
  heure: (heures: number, minutes: number) => `${heures} h ${String(minutes).padStart(2, '0')}`,

  deconnecter: 'Déconnecter',
  /** Le nom du bouton d'une ligne : son texte, puis l'appareil (le texte visible ouvre le nom, WCAG 2.5.3). */
  deconnecterLAppareil: (appareil: string) => `Déconnecter ${appareil}`,
  estDeconnecte: (appareil: string) => `${appareil} est déconnecté.`,
  deconnecterLesAutres: 'Déconnecter tous les autres',
  // La spec ne dit rien après « Déconnecter tous les autres » : cette phrase reprend la forme de la ligne seule. À confirmer.
  autresDeconnectes: 'Tes autres appareils sont déconnectés.',
  meDeconnecter: 'Me déconnecter',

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
  estRetiree: (nom: string) => `${nom} est retirée.`,
  empreinteAjoutee: 'L’empreinte est ajoutée.',
  estRenommee: (nom: string) => `Elle s’appelle maintenant ${nom}.`,
  nomDeLEmpreinte: 'Son nom',
  nomInvalide: 'Entre 1 et 40 caractères.',
  enregistrer: 'Enregistrer',
  dejaEnregistree: 'Cette empreinte est déjà dans la liste.',
  tropDEmpreintes: 'Dix empreintes, c’est le maximum : retires-en une d’abord.',
  preuveDemandee: 'Ce geste demande de prouver que c’est toi. Fais-le, puis recommence.',
  // La preuve récente (spec § 5) ; la feuille du code reprend les phrases du code de « Entrer » (`entrer.codeLibelle`…).
  prouveQueCEstToi: 'Prouve que c’est toi',
  cEstBienToi: 'C’est bien toi',
  unCodePartVers: (email: string) => `Un code part vers ${email}`,
  // Le contrat permet un compte sans adresse ; la spec n'en dit rien. À confirmer.
  tonAdresse: 'ton adresse',
} as const
