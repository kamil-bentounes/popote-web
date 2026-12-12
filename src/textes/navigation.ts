// Textes de la coque et des pages provisoires (« Entrer », « Sans foyer »). Les états communs (erreur, chargement, « introuvable ») sont dans `etats.ts`.
// Les titres des pages sont ici : le `head` d'une route reste dans le paquet d'entrée, chargé par toutes les pages, et un objet de textes
// entier y viendrait avec lui.
export const navigation = {
  allerAuContenu: 'Aller au contenu',
  titreAccueil: 'Popote',
  titreAujourdhui: 'Aujourd’hui · Popote',
  titreIntrouvable: 'Page introuvable · Popote',
  entrerAttente: 'Popote revient bientôt',
  titreSansFoyer: 'Sans foyer · Popote',
  sansFoyerAttente: 'Popote revient bientôt',
  titrePorte: 'Entrer · Popote',
  titreCode: 'Ton code · Popote',
  titreCle: 'Ton empreinte · Popote',
  titreRejoindre: 'Rejoindre · Popote',
  titreBienvenue: 'Bienvenue · Popote',
  titreCompte: 'Mon compte · Popote',
  titreBudget: 'Budget · Popote',
  titreBanque: 'Brancher le compte joint · Popote',
  titreRenouvelerBanque: 'Renouveler l’accès à la banque · Popote',
  titreReprendreBanque: 'Reprendre le compte joint · Popote',
  titrePoserBudget: 'Poser le budget · Popote',
  titreARanger: 'À ranger · Popote',
  titrePoint: 'Le point · Popote',
  titreReglagesBudget: 'Réglages du budget · Popote',
  titreNotifications: 'Notifications · Popote',
  titreSupprimer: 'Supprimer ton compte · Popote',
  titreAdieu: 'C’est supprimé · Popote',
} as const
