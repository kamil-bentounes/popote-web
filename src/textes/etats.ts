// Les phrases des états communs d'erreur et de chargement (amendement A3 du plan : F18 à F21 en sont la seule source ; un parcours
// qui rencontre l'un de ces états rend le composant et ne redéfinit pas sa phrase). Aucune phrase ne vient d'un `detail`, d'un
// `message` ou d'une pile : l'écran choisit d'après le `type` du problème, puis la classe de statut (`erreurs.ts`).
export const etats = {
  chargement: 'Un instant…',
  erreurTitre: 'Quelque chose s’est mal passé',
  aide: 'Réessaie dans un instant.',
  moduleIndisponible: 'Popote n’a pas pu charger cette page. Vérifie ta connexion.',
  reessayer: 'Réessayer',
  retourAccueil: 'Retour à l’accueil',
  reference: 'Si ça continue, donne cette référence :',
} as const

/** Le code d'un problème (la fin de son `type`, `https://notre-popote.fr/problemes/<code>`) vers sa phrase. Une table : un `Map` n'a rien d'hérité. */
export const problemes: ReadonlyMap<string, string> = new Map([
  ['erreur_interne', 'Popote a un souci de son côté.'],
  ['service_indisponible', 'Popote est momentanément indisponible.'],
  ['base_indisponible', 'Popote est momentanément indisponible.'],
  ['reessayer', 'Popote est un peu occupée, ça devrait passer tout de suite.'],
  ['delai_depasse', 'Popote met trop de temps à répondre.'],
  ['mauvaise_passerelle', 'Popote est momentanément indisponible.'],
  ['delai_de_passerelle_depasse', 'Popote met trop de temps à répondre.'],
  ['introuvable', 'Ce que tu cherches n’existe plus, ou n’est pas dans ton foyer.'],
  ['interdit', 'Tu n’as pas le droit de faire ça.'],
  ['conflit', 'Quelqu’un vient de modifier la même chose.'],
  ['precondition_echouee', 'Quelqu’un vient de modifier la même chose.'],
  ['donnees_invalides', 'Popote n’a pas compris ce qui a été envoyé.'],
  ['requete_mal_formee', 'Popote n’a pas compris ce qui a été envoyé.'],
])
