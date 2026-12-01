// Textes de la coque et des pages provisoires (« Entrer », « introuvable », erreur de route).
// F19 remplace le contenu de `NonTrouvee` par l'état complet (l'erreur de route est dans `etats.ts`).
export const navigation = {
  allerAuContenu: 'Aller au contenu',
  titreEntrer: 'Entrer · Popote',
  titreAccueil: 'Popote',
  titreAccueilConnecte: 'Accueil · Popote',
  accueil: 'Accueil',
  titreIntrouvable: 'Page introuvable · Popote',
  entrerAttente: 'Popote revient bientôt',
  introuvable: 'Page introuvable',
  introuvableAide: 'L’adresse demandée n’existe pas.',
  retourAccueil: 'Retour à l’accueil',
} as const
