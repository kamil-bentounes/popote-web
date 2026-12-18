import type { DishType } from '../api/ressources/menu-proposal'
import type { OpenState, Stage } from '../cooking/places'
import type { Phrase } from './budget'
import { applianceName, capitalized, listed } from './plan'

// Les textes de l'entrée du monde Cuisiner et du haut d'une session (spec du monde Cuisiner, § 3 et § 5), au mot près. Les jours et
// les heures arrivent déjà écrits (`src/cooking/phrases.ts`). Les phrases marquées « proposé » manquent à la spec.
const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'
const counted = (count: number, one: string, many: string) => `${count} ${isOne(count) ? one : many}`
const parts = (count: number) => counted(count, 'part', 'parts')
const trays = (count: number) => counted(count, 'barquette', 'barquettes')
const items = (count: number) => counted(count, 'article', 'articles')

/** Le foyer n'a pas dit ses allergies (§ 4.7) : au menu proposé comme au remplaçant d'un article. */
export const allergiesUnknown: Phrase = { strong: 'Je ne connais pas tes allergies\u202f:', after: ' vérifie les ingrédients.' }

/** Le plafond du jour de Popote (§ 4.7, `limite_assistant`), à ne pas confondre avec le quota du mois d'une lecture ou d'une invention. */
export const dayLimitReached = { strong: 'Popote a atteint sa limite du jour\u202f:', after: ' elle repart demain.' } as const satisfies Phrase

// Proposé : la spec ne nomme que la soupe et le plat au four.
const DISH_TYPES: Readonly<Record<DishType, string>> = {
  soup: 'soupe',
  salad: 'salade',
  gratin: 'gratin',
  pie: 'tarte',
  curry: 'curry',
  stew: 'plat mijoté',
  pasta: 'pâtes',
  rice: 'riz',
  oven_dish: 'plat au four',
  other: 'plat d’un autre genre',
}

/** Ce que Popote a compris d'une phrase sur le menu ; le temps arrive écrit. */
export interface UnderstoodPhrase {
  dishTypes: readonly DishType[]
  foods: readonly string[]
  appliance: string | null
  duration: string | null
}

export const cooking = {
  heading: 'Cuisiner',
  backHome: 'Retour à l’accueil',
  /** Proposé, sur le modèle de « J'ouvre le frigo… ». */
  loading: 'Je regarde où on en est…',

  /** Le jour d'une pause commencée la veille : « En pause depuis hier. » */
  yesterday: 'hier',
  /** La bulle (§ 5) : une seule chose à faire, dans l'ordre de priorité de l'API. */
  bubble: {
    /** « Dring ! Sors « Lasagnes » du four. » : la phrase de l'alarme de la cuisine. */
    alarm: (phrase: string): Phrase => ({ strong: 'Dring\u202f!', after: ` ${phrase}` }),
    /** Sans le minuteur, que l'API rend pourtant avec la bulle. */
    ringing: { strong: 'Dring\u202f!', after: ' Un minuteur sonne.' },
    cooking: (done: number, total: number): Phrase => ({ strong: 'On est en cuisine.', after: ` ${counted(done, 'étape', 'étapes')} sur ${total}.` }),
    toStore: (count: number): Phrase => ({ strong: 'C’est cuit\u202f!', after: ` ${trays(count)} à ranger.` }),
    /** Passé un jour, la question de la cuisine (§ 11.6). */
    paused: (since: string | null, long: boolean): Phrase => ({
      strong: 'En pause',
      after: `${since === null ? '' : ` depuis ${since}`}. ${long ? 'On reprend, ou on arrête\u202f?' : 'On reprend\u202f?'}`,
    }),
    ready: { strong: 'Tout est là.', after: ' On cuisine quand tu veux.' },
    shopping: (count: number): Phrase => ({ strong: items(count), after: ' à prendre.' }),
    missing: (count: number): Phrase => ({ strong: `Il manque ${parts(count)}`, after: ' au menu.' }),
    /** Proposé : le menu fait déjà ses parts, il reste à le valider. */
    full: (count: number): Phrase => ({ strong: parts(count), after: ' au menu.' }),
    nothing: { strong: 'On cuisine quoi\u202f?' },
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
  /** Deux sessions du même nom : l'heure où chacune est née. */
  sessionAt: (name: string, time: string) => `${name}, ${time}`,
  /** Deux sessions du même nom nées dans la même minute : leur rang de naissance. */
  sessionRank: (name: string, rank: number) => `${name} (${rank})`,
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
  sessionServings: (retained: number, target: number) => (retained < target ? `${parts(retained)} sur ${target}` : parts(retained)),
  more: (session: string) => `Plus d’actions pour la ${session.charAt(0).toLocaleLowerCase('fr')}${session.slice(1)}`,
  newSession: 'Nouvelle session',
  /** Le menu ouvert est celui du foyer, que l'autre a pu ouvrir : l'API ne dit pas qui, la phrase non plus. */
  menuOpen: {
    title: 'Un menu est déjà en cours.',
    question: 'Je le reprends, ou j’en ouvre un autre\u202f?',
    resume: 'Je le reprends',
    another: 'J’en ouvre un autre',
  },

  myRecipes: 'Mes recettes',
  latestRecipes: 'Les dernières recettes',
  allRecipes: 'Toutes les recettes',
  addRecipe: 'Ajouter une recette',

  /** Le « … » d'une carte, avant la cuisine. */
  actions: {
    when: 'C’est pour quand\u202f?',
    cancel: 'Annuler la session',
    close: 'Fermer',
  },
  cancellation: {
    title: 'Annuler la session\u202f?',
    warning: 'Ce que tu as déjà acheté reste au placard.',
    /** Proposé : le bouton qui annule, et celui qui garde la session. */
    confirm: 'Oui, l’annuler',
    keep: 'La garder',
    /** Proposé : la cuisine a commencé entre-temps. */
    tooLate: 'La cuisine a commencé\u202f: elle ne s’annule plus.',
  },
  /** « C'est pour quand ? » : proposé, la spec n'en dit que le nom. */
  day: {
    label: 'Le jour',
    save: 'C’est noté',
    clear: 'Sans jour',
    past: 'Ce jour est déjà passé.',
    stale: 'Elle a changé entre-temps\u202f: voici ce qui est posé.',
    tooLate: 'La cuisine a commencé\u202f: son jour ne change plus.',
  },

  /** Le haut d'une session (§ 3). */
  stages: 'Les étapes de la session',
  stage: { menu: 'Menu', shopping: 'Courses', cooking: 'Cuisine', storing: 'Rangement' } satisfies Record<Stage, string>,
  stageStatus: { done: 'faite', current: 'en cours', upcoming: 'à venir' },
  backToWorld: 'Retour à Cuisiner',
  /** L'adresse d'une session que l'API ne trouve pas. */
  gone: { title: 'Session introuvable', help: 'Cette session n’existe plus.' },
  /** Une étape dont l'écran n'est pas encore construit. */
  stepSoon: 'Cet écran arrive bientôt.',
  /** Le nom de la session dans la cuisine rouverte sans réseau, avant que la session se lise. */
  kitchenOffline: 'Session en cuisine',

  /** « Combien de parts ? » (§ 6.1). */
  target: {
    ask: { strong: 'On cuisine quoi\u202f?', after: ' Combien de parts\u202f?' },
    label: 'Combien de parts\u202f?',
    other: 'Autre',
    /** Proposé : le champ de « Autre », et ce qu'il refuse (« 2,5 » comme « 41 »). */
    otherLabel: 'Combien de parts, de 1 à 40\u202f?',
    refused: 'Un nombre entier de parts, de 1 à 40.',
    /** Proposé : le jour dit à Popote est passé quand la session s'ouvre. */
    pastDay: 'Ce jour est déjà passé\u202f: touche encore, je l’ouvre sans jour.',
    chosen: (count: number): Phrase => ({ strong: `${parts(count)}.`, after: ' Je te propose un menu, ou tu choisis\u202f?' }),
    propose: 'Propose-moi',
    choose: 'Je choisis',
  },

  /** Le menu « Je choisis » (§ 6.3, § 4.3). */
  menu: {
    counter: (retained: number, target: number) => `${retained} / ${parts(target)}`,
    under: (missing: number): Phrase => ({ strong: 'Choisis ce qui te fait envie.', after: ` Il manque ${parts(missing)}.` }),
    reached: (target: number): Phrase => ({ strong: `${target} sur ${target}\u202f!`, after: ' On passe aux courses\u202f?' }),
    /** Proposé : au-dessus de la cible, la spec ne veut pas d'alerte. */
    over: (retained: number): Phrase => ({ strong: `${parts(retained)}.`, after: ' On passe aux courses\u202f?' }),
    toShopping: 'On passe aux courses',
    /** Sous la cible, « On passe aux courses » reste possible : Popote le dit d'abord (§ 6.3). */
    goAnyway: (missing: number): Phrase => ({ strong: `Il manque ${parts(missing)}.`, after: ' J’en propose, ou on y va comme ça\u202f?' }),
    /** Proposé : la liste des recettes retenues, et ce qui les change. */
    retained: 'Au menu',
    servings: (count: number) => parts(count),
    add: (title: string) => `Ajouter «\u00a0${title}\u00a0» au menu`,
    fewer: (title: string) => `Une part de moins pour «\u00a0${title}\u00a0»`,
    more: (title: string) => `Une part de plus pour «\u00a0${title}\u00a0»`,
    atMost: (max: number) => `${max} parts au plus par recette.`,
    retainedMark: (count: number) => `Retenue · ${parts(count)}`,
    tooMany: { strong: 'C’est plus de 3 fois la recette.', after: ' Il faudra plusieurs plats.' },
    /** Proposé, sauf la question des parts (§ 4.3) : ce que Popote dit d'un refus. */
    noServings: { strong: 'Pour combien de parts est-elle écrite\u202f?', after: ' Elle ne le dit pas\u202f: je ne peux pas encore la retenir.' },
    never: 'Tu l’as marquée «\u00a0Plus jamais\u00a0»\u202f: elle reste hors du menu.',
    tooManyRecipes: (max: number) => `${max} recettes au plus dans une session.`,
    stale: 'Le menu a changé entre-temps\u202f: voici ce qui est posé.',
    tooLate: 'La cuisine a commencé\u202f: le menu ne change plus.',
    /** Sous la cible : Popote propose le menu, ou de compléter celui qui est choisi (§ 6.1, § 6.3). */
    propose: 'Propose-moi',
    complete: 'J’en propose',
  },

  /** Le menu que Popote propose (§ 6.2). */
  proposal: {
    loading: 'Je regarde ton frigo, vos objectifs, ce que vous avez aimé…',
    here: (allFreeze: boolean): Phrase => ({ strong: 'Voilà un menu.', after: allFreeze ? ' Tout se congèle. Ça te va\u202f?' : ' Ça te va\u202f?' }),
    /** Proposé : la spec ne dit que la limite de 30 parts ; l'API rend les parts du menu quand la cible ne se fait pas. */
    reducedTo: (count: number): Phrase => ({ strong: `Je m’arrête à ${parts(count)}\u202f:`, after: ' je n’ai pas de quoi en faire plus. Ça te va\u202f?' }),
    allergiesUnknown,
    /** Proposé : la liste des cartes et le résumé, nommés pour un lecteur d'écran. */
    list: 'Le menu proposé',
    summary: 'Le menu en bref',
    servings: (count: number) => parts(count),
    /** Proposé : le temps du menu, tant que l'API le calcule. */
    computing: 'Je calcule le temps…',
    estimate: (amount: string) => `≈ ${amount}`,
    /**
     * La raison d'une carte, d'une liste fermée. « Avec tes … » est proposé ainsi : l'API rend l'aliment, pas sa quantité ni son
     * genre. Elle l'écrit avec une capitale, comme une ligne de la liste ; après le deux-points, c'est un nom commun.
     */
    reason: {
      withStock: (food: string) => `Avec ce qui reste\u202f: ${food.charAt(0).toLocaleLowerCase('fr') + food.slice(1)}`,
      protein: (grams: string) => `${grams} de protéines par part`,
      neverTried: (duration: string) => `Jamais essayée, ${duration} pour toi`,
      liked: 'Vous avez aimé',
      quick: (duration: string) => `Prête en ${duration}`,
      freezesWell: 'Se congèle bien',
    },
    change: 'Changer',
    changeLabel: (title: string) => `Changer «\u00a0${title}\u00a0»`,
    fine: 'Ça me va',
    another: 'Autre menu',
    choose: 'Je choisis',
    stamp: 'Menu validé',
    validated: { strong: 'Menu validé\u202f!', after: ' Je prépare la liste de courses.' },
    /** Proposé : ce que Popote dit au bout du classement, d'un menu périmé, de la dernière carte qu'on retire, ou sans rien à proposer. */
    noMore: 'Je n’ai pas d’autre menu à te proposer.',
    stale: 'Le menu a changé entre-temps\u202f: en voici un à jour.',
    lastCard: 'Je garde au moins une recette au menu.',
    nothing: { strong: 'Je n’ai pas de menu à te proposer.', after: ' Choisis tes recettes.' },
    /**
     * « Le dire » : le récapitulatif de ce que Popote a compris (« **Sans soupe : compris.** »), et la phrase qui ne dit aucun filtre.
     * Proposé : la forme des filtres autres qu'un type de plat écarté.
     */
    understood: ({ dishTypes, foods, appliance, duration }: UnderstoodPhrase): Phrase => {
      const said = [
        ...dishTypes.map((dishType) => `sans ${DISH_TYPES[dishType]}`),
        ...foods.map((food) => `sans ${food}`),
        ...(appliance === null ? [] : [`avec ${applianceName(appliance).the}`]),
        ...(duration === null ? [] : [`en ${duration} au plus`]),
      ]
      return { strong: `${capitalized(listed(said))}\u202f: compris.` }
    },
    notUnderstood: 'Je n’ai pas compris ce que tu veux changer. Dis-le autrement\u202f?',
    /** Proposé : la phrase en cours de lecture, et ce que dit Popote quand elle écarte trop d'aliments ou ne peut pas la lire. */
    reading: 'Je lis ta phrase…',
    tooMany: 'Ça fait trop d’aliments à écarter d’un coup. Dis-en moins\u202f?',
    unreadable: 'Je n’arrive pas à lire ta phrase pour l’instant. Réessaie dans un moment.',
    /** Proposé : la feuille qu'ouvre la barre « Parle-moi, ou écris », et l'écoute qui n'a rien donné, où écrire reste possible. */
    say: {
      title: 'Que veux-tu changer\u202f?',
      phrase: 'Ta phrase',
      example: 'Pas de soupe, plutôt un plat au four',
      empty: 'Écris ce que tu veux changer.',
      send: 'Envoyer',
    },
    refused: { strong: 'Le micro est refusé.', after: ' Autorise-le dans les réglages du navigateur, ou écris-le.' } satisfies Phrase,
    failed: { strong: 'Je n’ai pas pu écouter.', after: ' Réessaie, ou écris-le.' } satisfies Phrase,
  },
} as const
