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
} as const
