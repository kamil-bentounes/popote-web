import type { OpenState, Stage } from '../cooking/places'
import type { Phrase } from './budget'

// Les textes de l'entrée du monde Cuisiner et du haut d'une session (spec du monde Cuisiner, § 3 et § 5), au mot près. Les jours et
// les heures arrivent déjà écrits (`src/cooking/phrases.ts`). Les phrases marquées « proposé » manquent à la spec.
const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'
const counted = (count: number, one: string, many: string) => `${count} ${isOne(count) ? one : many}`
const parts = (count: number) => counted(count, 'part', 'parts')
const trays = (count: number) => counted(count, 'barquette', 'barquettes')
const items = (count: number) => counted(count, 'article', 'articles')

export const cooking = {
  heading: 'Cuisiner',
  backHome: 'Retour à l’accueil',
  /** Proposé, sur le modèle de « J'ouvre le frigo… ». */
  loading: 'Je regarde où on en est…',

  /** La bulle (§ 5) : une seule chose à faire, dans l'ordre de priorité de l'API. */
  bubble: {
    /** La spec dit « Sors les lasagnes du four. » : l'état du monde ne nomme ni la recette ni le geste (question posée). */
    ringing: { strong: 'Dring !', after: ' Un minuteur sonne.' },
    cooking: (done: number, total: number): Phrase => ({ strong: 'On est en cuisine.', after: ` ${done} étapes sur ${total}.` }),
    toStore: (count: number): Phrase => ({ strong: 'C’est cuit !', after: ` ${trays(count)} à ranger.` }),
    paused: (since: string | null): Phrase => ({ strong: 'En pause', after: since === null ? '. On reprend ?' : ` depuis ${since}. On reprend ?` }),
    ready: { strong: 'Tout est là.', after: ' On cuisine quand tu veux.' },
    shopping: (count: number): Phrase => ({ strong: items(count), after: ' à prendre.' }),
    missing: (count: number): Phrase => ({ strong: `Il manque ${parts(count)}`, after: ' au menu.' }),
    /** Proposé : le menu fait déjà ses parts, il reste à le valider. */
    full: (count: number): Phrase => ({ strong: parts(count), after: ' au menu.' }),
    nothing: { strong: 'On cuisine quoi ?' },
  },
  action: {
    see: 'Voir',
    resume: 'Reprendre',
    store: 'Ranger',
    start: 'C’est parti',
    shoppingList: 'Voir la liste',
    finishMenu: 'Finir le menu',
  },

  sessions: 'Les sessions ouvertes',
  sessionOn: (weekday: string) => `Session de ${weekday}`,
  sessionOf: (day: string) => `Session du ${day}`,
  /** L'état d'une session sur sa carte : les mots de la spec, § 4.2. */
  state: {
    menu: 'Menu',
    shopping: 'Courses',
    ready: 'Prête',
    cooking: 'En cuisine',
    paused: 'En pause',
    to_store: 'À ranger',
  } satisfies Record<OpenState, string>,
  servings: parts,
  more: (session: string) => `Plus d’actions pour la ${session}`,
  newSession: 'Nouvelle session',
  menuOpen: {
    title: 'Tu as déjà un menu en cours.',
    question: 'Je le reprends, ou j’en ouvre un autre ?',
    resume: 'Je le reprends',
    another: 'J’en ouvre un autre',
  },

  myRecipes: 'Mes recettes',
  allRecipes: 'Toutes les recettes',
  addRecipe: 'Ajouter une recette',

  /** Le « … » d'une carte, avant la cuisine. */
  actions: {
    when: 'C’est pour quand ?',
    cancel: 'Annuler la session',
    close: 'Fermer',
  },
  cancellation: {
    title: 'Annuler la session ?',
    warning: 'Ce que tu as déjà acheté reste au placard.',
    /** Proposé : le bouton qui annule, et celui qui garde la session. */
    confirm: 'Oui, l’annuler',
    keep: 'La garder',
    /** Proposé : la cuisine a commencé entre-temps. */
    tooLate: 'La cuisine a commencé : elle ne s’annule plus.',
  },
  /** « C'est pour quand ? » : proposé, la spec n'en dit que le nom. */
  day: {
    label: 'Le jour',
    save: 'C’est noté',
    clear: 'Sans jour',
    past: 'Ce jour est déjà passé.',
    stale: 'Elle a changé entre-temps : voici ce qui est posé.',
    tooLate: 'La cuisine a commencé : son jour ne change plus.',
  },

  /** Le haut d'une session (§ 3). */
  stages: 'Les étapes de la session',
  stage: { menu: 'Menu', shopping: 'Courses', cooking: 'Cuisine', storing: 'Rangement' } satisfies Record<Stage, string>,
  stageStatus: { done: 'faite', current: 'en cours', upcoming: 'à venir' },
  backToWorld: 'Retour à Cuisiner',
  /** Une étape dont l'écran n'est pas encore construit. */
  stepSoon: 'Cet écran arrive bientôt.',
  /** Le nom de la session dans la cuisine rouverte sans réseau, avant que la session se lise. */
  kitchenOffline: 'Session en cuisine',

  /** « Combien de parts ? » (§ 6.1). */
  target: {
    ask: { strong: 'On cuisine quoi ?', after: ' Combien de parts ?' },
    label: 'Combien de parts ?',
    other: 'Autre',
    /** Proposé : le champ de « Autre », et ce qu'il refuse. */
    otherLabel: 'Combien de parts, de 1 à 40 ?',
    outOfBounds: 'Entre 1 et 40 parts.',
    chosen: (count: number): Phrase => ({ strong: `${parts(count)}.`, after: ' Je te propose un menu, ou tu choisis ?' }),
    propose: 'Propose-moi',
    choose: 'Je choisis',
  },

  /** Le menu « Je choisis » (§ 6.3, § 4.3). */
  menu: {
    counter: (retained: number, target: number) => `${retained} / ${parts(target)}`,
    under: (missing: number): Phrase => ({ strong: 'Choisis ce qui te fait envie.', after: ` Il manque ${parts(missing)}.` }),
    reached: (target: number): Phrase => ({ strong: `${target} sur ${target} !`, after: ' On passe aux courses ?' }),
    /** Proposé : au-dessus de la cible, la spec ne veut pas d'alerte. */
    over: (retained: number): Phrase => ({ strong: `${parts(retained)}.`, after: ' On passe aux courses ?' }),
    toShopping: 'On passe aux courses',
    /** Proposé : la liste des recettes retenues, et ce qui les change. */
    retained: 'Au menu',
    servings: (count: number) => parts(count),
    add: (title: string) => `Ajouter « ${title} » au menu`,
    fewer: (title: string) => `Une part de moins pour « ${title} »`,
    more: (title: string) => `Une part de plus pour « ${title} »`,
    retainedMark: (count: number) => `Retenue · ${parts(count)}`,
    tooMany: { strong: 'C’est plus de 3 fois la recette.', after: ' Il faudra plusieurs plats.' },
    /** Proposé, sauf la question des parts (§ 4.3) : ce que Popote dit d'un refus. */
    noServings: { strong: 'Pour combien de parts est-elle écrite ?', after: ' Elle ne le dit pas : je ne peux pas encore la retenir.' },
    never: 'Tu l’as marquée « Plus jamais » : elle reste hors du menu.',
    tooManyRecipes: (max: number) => `${max} recettes au plus dans une session.`,
    stale: 'Le menu a changé entre-temps : voici ce qui est posé.',
    tooLate: 'La cuisine a commencé : le menu ne change plus.',
  },
} as const
