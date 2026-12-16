import { navigation } from '../../textes/navigation'

// Les écrans d'où un signalement peut partir, par leur code : ce que l'API reçoit (« son nom, jamais son contenu », spec § 10.1). Le
// ticket montre leur nom, le titre de la page sans « · Popote » : une seule source, que `screens.test.ts` compare au `head` de chaque route.
const SCREENS = {
  accueil: 'titreAujourdhui',
  bienvenue: 'titreBienvenue',
  budget: 'titreBudget',
  'budget/banque': 'titreBanque',
  'budget/banque/perso': 'titreBanquePerso',
  'budget/banque/renouveler': 'titreRenouvelerBanque',
  'budget/banque/reprendre': 'titreReprendreBanque',
  'budget/banque/changer': 'titreChangerDeBanque',
  'budget/operations': 'titreARanger',
  'budget/perso': 'titreMonCompte',
  'budget/point': 'titrePoint',
  'budget/poser': 'titrePoserBudget',
  'budget/reglages': 'titreReglagesBudget',
  compte: 'titreCompte',
  'compte/partir': 'titrePartir',
  'compte/quitter': 'titreQuitter',
  'compte/supprimer': 'titreSupprimer',
  courses: 'titreCourses',
  'courses/ticket': 'titreTicket',
  cuisiner: 'titreCuisiner',
  'cuisiner/nouvelle': 'titreNouvelleSession',
  'cuisiner/session/id': 'titreSession',
  'cuisiner/session/id/cuisine': 'titreEnCuisine',
  'cuisiner/session/id/menu': 'titreMenu',
  'cuisiner/session/id/plan': 'titrePlan',
  'cuisiner/session/id/ranger': 'titreRanger',
  foyer: 'titreFoyer',
  'foyer/retirer/id': 'titreRetirer',
  frigo: 'titreFrigo',
  'frigo/ajouter': 'titreFrigo',
  'frigo/plat/dishid': 'titreFrigo',
  recettes: 'titreRecettes',
  'recettes/ajouter': 'titreAjouterRecette',
  'recettes/brouillon/id': 'titreBrouillon',
  'recettes/id': 'titreRecette',
  'recettes/inventer': 'titreInventerRecette',
  reglages: 'titreReglages',
  'reglages/a-propos': 'titreAPropos',
  'reglages/aide': 'titreAide',
  'reglages/aide/bug': 'titreSignaler',
  'reglages/aide/id': 'titreSignalement',
  'reglages/cuisine': 'titreCuisine',
  'reglages/cuisine/retenu': 'titreRetenu',
  'reglages/donnees': 'titreDonnees',
  'reglages/foyer': 'titreReglagesFoyer',
  'reglages/notifications': 'titreNotifications',
  'reglages/objectifs': 'titreObjectifs',
  'reglages/objectifs/ce-que-je-mange': 'titreCeQueJeMange',
  'reglages/objectifs/memberid': 'titreObjectifsDuMembre',
  'reglages/popote': 'titrePopote',
  'reglages/popote/savoir': 'titreSavoir',
  'sans-foyer': 'titreSansFoyer',
  semaine: 'titreSemaine',
  'semaine/bilan': 'titreBilan',
  'semaine/jour/date': 'titreSemaine',
} as const satisfies Record<string, keyof typeof navigation>

export type ScreenCode = keyof typeof SCREENS

export const SCREEN_CODES = Object.keys(SCREENS) as ScreenCode[]

export const isScreen = (code: string): code is ScreenCode => Object.hasOwn(SCREENS, code)

export const screenName = (code: ScreenCode) => navigation[SCREENS[code]].replace(/ · Popote$/, '')
