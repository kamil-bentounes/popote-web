// Les phrases des états communs d'erreur et de chargement (amendement A3 du plan : F18 à F21 en sont la seule source ; un parcours
// qui rencontre l'un de ces états rend le composant et ne redéfinit pas sa phrase). Aucune phrase ne vient d'un `detail`, d'un
// `message` ou d'une pile : l'écran choisit d'après le `type` du problème, puis la classe de statut (`erreurs.ts`).
export const etats = {
  chargement: 'Un instant…',
  chargementHorsLigne: 'J’ouvrirai la page quand le réseau revient.',
  erreurTitre: 'Quelque chose s’est mal passé',
  aide: 'Réessaie dans un instant.',
  moduleIndisponible: 'Popote n’a pas pu charger cette page. Vérifie ta connexion.',
  reessayer: 'Réessayer',
  retourAccueil: 'Retour à l’accueil',
  introuvableTitre: 'Page introuvable',
  introuvableAide: 'L’adresse demandée n’existe pas.',
  reference: 'Si ça continue, donne cette référence\u202f:',
  /** Ouvre « Signaler un bug » depuis l'écran en panne (spec « Foyer et réglages », § 10.1). */
  signaler: 'Signaler',
} as const

export interface Probleme {
  phrase: string
  /** Ce qu'on ajoute sous la phrase ; `null` : rien (la phrase dit déjà tout, ou il n'y a rien à tenter). */
  aide: string | null
  /** Réessayer peut-il servir ? Un `404` ou un `403` ne se répare pas en recommençant : ni bouton ni aide. */
  rejouable: boolean
}

const reessaie = (phrase: string, aide: string | null = etats.aide): Probleme => ({ phrase, aide, rejouable: true })
const definitif = (phrase: string): Probleme => ({ phrase, aide: null, rejouable: false })

/** Ce qu'on propose quand l'erreur n'a pas de phrase à elle (classe de statut, réseau, inattendu) : on peut réessayer. */
export const parDefaut: Pick<Probleme, 'aide' | 'rejouable'> = { aide: etats.aide, rejouable: true }

const introuvable = definitif('Ce que tu cherches n’existe plus, ou n’est pas dans ton foyer.')
const interdit = definitif('Tu n’as pas le droit de faire ça.')
const incompris = definitif('Popote n’a pas compris ce qui a été envoyé.')

/** Le code d'un problème (la fin de son `type`, `https://notre-popote.fr/problemes/<code>`) vers sa phrase. Une table : un `Map` n'a rien d'hérité. */
export const problemes: ReadonlyMap<string, Probleme> = new Map([
  ['erreur_interne', reessaie('Popote a un souci de son côté.')],
  ['service_indisponible', reessaie('Popote est momentanément indisponible.')],
  ['base_indisponible', reessaie('Popote est momentanément indisponible.')],
  ['reessayer', reessaie('Popote est un peu occupée, ça devrait passer tout de suite.', null)],
  ['delai_depasse', reessaie('Popote met trop de temps à répondre.')],
  ['mauvaise_passerelle', reessaie('Popote est momentanément indisponible.')],
  ['delai_de_passerelle_depasse', reessaie('Popote met trop de temps à répondre.')],
  ['introuvable', introuvable],
  ['interdit', interdit],
  ['conflit', reessaie('Quelqu’un vient de modifier la même chose.', 'Réessaie pour voir la dernière version.')],
  ['precondition_echouee', reessaie('Quelqu’un vient de modifier la même chose.', 'Réessaie pour voir la dernière version.')],
  ['donnees_invalides', incompris],
  ['requete_mal_formee', incompris],
  // Le serveur n'a pas de banque branchée : le Budget marche sans, la lecture des comptes viendra.
  ['banque_non_configuree', definitif('Le branchement de la banque arrive bientôt.')],
  // Aucun modèle n'est admis pour cette tâche : réessayer n'y change rien.
  ['pas_encore_possible', definitif('Popote ne sait pas encore faire ça.')],
  // En pause (§ 11.5), rien ne se branche ni ne se pose à un seul : réessayer n'y change rien.
  ['plan_en_pause', definitif('Le budget est en pause\u202f: il reprend quand vous serez deux.')],
])

/**
 * Le statut d'un refus dont le code n'est pas au catalogue (`signalement_introuvable`), vers sa phrase : ce que dit le statut ne se
 * répare pas en recommençant, et « Réessayer » rejouerait le même refus sans fin.
 */
export const problemesDeStatut: ReadonlyMap<number, Probleme> = new Map([
  [400, incompris],
  [403, interdit],
  [404, introuvable],
  [410, introuvable],
  [422, incompris],
])
