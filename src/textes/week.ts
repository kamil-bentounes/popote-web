// Les phrases de l'écran Semaine (spec du monde Semaine et Frigo, § 4.4, § 5 et § 16), au mot près. Les jours arrivent déjà écrits
// (`src/week/days.ts`) : ce catalogue ne compte aucune date. Les phrases marquées « proposé » manquent à la spec (question posée).
import type { Phrase } from './budget'
import { elides, inSentence, ofDish, pluralOf } from './today'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'
const list = new Intl.ListFormat('fr', { type: 'conjunction' })
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

type Meal = 'lunch' | 'dinner'
const MEAL = { lunch: 'midi', dinner: 'soir' } as const

/** Celui ou ceux dont parle une phrase : moi, l'autre membre (son prénom), ou nous deux. */
export type Who = { kind: 'me' } | { kind: 'other'; firstName: string } | { kind: 'both' }

/** Le mot d'un jour dans une phrase, `offset` jours après aujourd'hui : « aujourd’hui », « demain », « hier », sinon le jour écrit. */
function dayWord(offset: number, weekday: string): string {
  if (offset === 0) return 'aujourd’hui'
  if (offset === 1) return 'demain'
  if (offset === -1) return 'hier'
  return weekday
}

/** « ce soir », « demain midi », « hier soir », « mardi soir » */
function moment(offset: number, weekday: string, meal: Meal): string {
  return `${offset === 0 ? 'ce' : dayWord(offset, weekday)} ${MEAL[meal]}`
}

/** « hier, le reste de la journée » : ce qui se mange hors des repas d'un jour, dans une phrase (proposé). */
function restMoment(offset: number, weekday: string): string {
  return `${dayWord(offset, weekday)}, le reste de la journée`
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const dayMarked = 'je ne note pas ce jour'
const mealsToFill = 'Les repas à remplir'
/** Où ajouter des repas à remplir : le bouton « … » de la semaine, puis ce réglage. */
const addMealsToFill = ` Pour en ajouter\u202f: «\u202f…\u202f» puis «\u202f${mealsToFill}\u202f».`

/** « de Léa », « d’Anaïs » : l'élision devant une voyelle ; jamais devant un « h », souvent aspiré (« de hachis »). Un plat : `ofDish` (today.ts). */
export const of = (name: string) => (elides(name) ? `d’${name}` : `de ${name}`)

export const week = {
  heading: 'Semaine',
  backToHome: 'Retour à l’accueil',
  /** Proposé, sur le modèle de « Je lis le budget… ». */
  loading: 'Je lis la semaine…',
  onlyMe: 'Moi seulement',
  seeFridge: 'Voir le frigo',
  /** Le bouton « … » et sa feuille : ce qui ne se demande pas tous les jours (proposé). */
  more: 'Plus de choix',
  /** Proposé : la spec dit « Glisser vers la droite montre les sept jours d'avant ». */
  daysBefore: 'Les sept jours d’avant',
  /** Le nom du bandeau et de la liste, pour un lecteur d'écran (proposé). */
  strip: 'Les jours',
  days: 'Les repas',
  today: 'Aujourd’hui',
  tomorrow: 'Demain',
  /** Soi, dans l'interrupteur du détail d'un jour et du bilan. */
  me: 'Moi',
  /** Le retour du détail d'un jour et du bilan. */
  backToWeek: 'Retour à la semaine',
  dayMarked,
  meals: { lunch: 'Midi', dinner: 'Soir' },
  dayWord,
  moment,
  restMoment,
  capitalized,

  slot: {
    nothing_planned: 'rien de prévu',
    away: 'pas là',
    /** Un repas noté « rien », avec sa coche (§ 4.4). */
    nothing_eaten: 'rien',
  },
  notNoted: 'pas noté',
  /** Le nom de la coche de « rien », pour un lecteur d'écran : rien mangé est une note. */
  noted: 'noté',
  /** « pas noté : lasagnes » : le plat prévu d'un repas passé qui n'est pas noté. */
  notNotedDish: (name: string) => `pas noté\u202f: ${name}`,
  label: {
    toTakeOut: (when: string) => `à sortir ${when}`,
    still_frozen: 'encore congelée',
    eat_today: 'à manger aujourd’hui',
    taken_out: 'sortie',
    /** Le nom de la coche, pour un lecteur d'écran. */
    eaten: 'mangé',
  },
  /** La part dressée pour l'autre (S1, « part de Léa »). */
  partOf: (firstName: string) => `part ${of(firstName)}`,
  forPeople: (firstNames: readonly string[]) => `pour ${list.format(firstNames)}`,
  /** Le nom d'un point du bandeau (§ 16) : « midi : rien de prévu ». */
  dot: (meal: Meal, state: 'empty' | 'away' | 'unnoted' | 'planned' | 'noted') =>
    `${MEAL[meal]}\u202f: ${{ empty: 'rien de prévu', away: 'pas là', unnoted: 'pas noté', planned: 'prévu', noted: 'noté' }[state]}`,
  /** Ce qu'un lecteur d'écran lit d'un repas (§ 16) : « mercredi 18, soir : curry, pour Sam et Léa, à sortir mardi soir ». */
  mealSentence: (day: string, meal: Meal, parts: readonly string[]) => `${day}, ${MEAL[meal]}\u202f: ${parts.join(', ')}`,

  bubble: {
    /** Le prénom manque quand celui qui a mangé la part a quitté le foyer (proposé, comme « L’autre » du budget). */
    someone: 'L’autre',
    /**
     * `when` manque quand l'API ne dit aucun repas perdu : la phrase s'arrête au plat. `offer`, le remplacement proposé (§ 6.1), prend la
     * place de « est à remplir » (proposé).
     */
    partTaken: (taker: string, count: number, dish: string | null, when: string | null, offer: string | null): Phrase => {
      const after = offer !== null ? ` ${offer}` : count <= 1 && when !== null ? ` Ton repas de ${when} est à remplir.` : ''
      return count <= 1 ? { strong: `${taker} a mangé ta part${dish === null ? '' : ` ${ofDish(dish)}`}.`, after } : { strong: `${taker} a mangé ${count} parts prévues pour toi.`, after }
    },
    /** Le bouton de la bulle 1 sans remplacement : la bulle ne dit plus ces parts, l'écran va au repas perdu. */
    look: 'Je regarde',
    /** « votre semaine » à deux, « ta semaine » seul (proposé). */
    freshPortions: (count: number, alone: boolean): Phrase => {
      const yours = alone ? 'ta semaine' : 'votre semaine'
      return isOne(count)
        ? { strong: 'Une part toute prête\u202f!', after: ` Je la place dans ${yours}\u202f?` }
        : { strong: `${count} parts toutes prêtes\u202f!`, after: ` Je les place dans ${yours}\u202f?` }
    },
    unplacedPortions: (count: number, dish: string, before: string): Phrase =>
      isOne(count)
        ? { strong: `Une part ${ofDish(dish)}`, after: ` n’est prévue nulle part avant ${before}.` }
        : { strong: `${count} parts ${ofDish(dish)}`, after: ` ne sont prévues nulle part avant ${before}.` },
    /** « Hier, 2 repas pas notés. » ; sur plusieurs jours, « Depuis lundi, 4 repas pas notés. » (proposé). */
    uncaughtMeals: (count: number, oldest: string, sameDay: boolean): Phrase => ({
      strong: `${sameDay ? capitalized(oldest) : `Depuis ${oldest}`}, ${count} ${isOne(count) ? 'repas pas noté' : 'repas pas notés'}.`,
      after: isOne(count) ? ' On le rattrape\u202f?' : ' On les rattrape\u202f?',
    }),
    /** « Ce soir : lasagnes. » */
    next: (when: string, dish: string) => `${capitalized(when)}\u202f: ${dish}.`,
    /** « Et demain midi, tu manges où ? » après le prochain repas prévu ; « Demain midi, tu manges où ? » seule (proposé). */
    emptyMeal: (when: string, afterNext: boolean) => (afterNext ? `Et ${when}, tu manges où\u202f?` : `${capitalized(when)}, tu manges où\u202f?`),
    coveredUntil: (when: string) => `C’est prévu jusqu’à ${when}.`,
    /** Rien à faire et rien de prévu : qui ne remplit aucun repas (proposé). */
    nothingToDo: 'Rien à faire pour l’instant.',
  },

  /** Popote place les parts (§ 5.1). */
  placement: {
    /** La réponse s'accorde avec la question de la bulle : « Je la place… ? » « Oui, place-la ». */
    placeThem: (count: number) => (isOne(count) ? 'Oui, place-la' : 'Oui, place-les'),
    placeThese: (count: number) => (isOne(count) ? 'Place-la' : 'Place-les'),
    /** La bulle 3, quand « Congeler » est permis : la fiche du plat congèle, après avoir dit ce qu'elle fait (§ 9). */
    freezeThem: (count: number) => (isOne(count) ? 'Congèle-la' : 'Congèle-les'),
    myself: 'Je le fais',
    /** Proposé, sur le modèle de « Je lis la semaine… ». */
    reading: 'Je prépare ma proposition…',
    /** Proposé : la proposition n'a pas pu être lue. */
    unread: 'Je n’ai pas pu préparer ma proposition.',
    fillMeals: {
      title: 'Je remplis quels repas\u202f?',
      dinners: 'Les soirs',
      lunches: 'Les midis',
      remember: 'Je m’en souviendrai.',
      confirm: 'C’est ça',
      /** Proposé : le choix noté n'a pas pu être lu. */
      unread: 'Je n’ai pas pu lire ton choix.',
      /** Proposé : au premier placement, aucun repas coché ne laisserait rien à placer. */
      pickOne: 'Coche au moins un repas\u202f: sinon, je n’ai rien à remplir.',
      /** Proposé : dans « … », comme dans Réglages › La cuisine, aucun repas est un choix. */
      none: 'Aucun repas coché\u202f: je ne remplirai rien pour toi.',
    },
    /** Dans « … » : changer les repas que Popote remplit pour moi. */
    fillMealsSetting: mealsToFill,
    /** Dans « … » : relancer le placement sur les repas encore vides. */
    replaceRest: 'Replace le reste',
    /** Un membre qui n'a pas encore choisi ses repas : Popote remplit ses soirs, et le dit. */
    defaultsFor: (firstName: string) => `Pour ${firstName}, je remplis ses soirs.`,
    /**
     * « Vos dîners jusqu’à jeudi. Le frigo d’abord, le congélateur ensuite. Ça te va ? » La spec ne donne que les dîners de deux
     * personnes : les midis, les deux, « Tes » ou « Les dîners de Léa » selon qui est servi, et l'ordre des lieux dit seulement quand
     * frigo et congélateur y sont, sont proposés. `until` est un jour, ou le repas même quand le dernier est aujourd'hui (« ce soir »).
     */
    recap: (meals: 'lunch' | 'dinner' | 'both', who: Who, until: string, fridgeThenFreezer: boolean): Phrase => {
      const kind = { lunch: 'midis', dinner: 'dîners', both: 'repas' }[meals]
      const whose = who.kind === 'both' ? `Vos ${kind}` : who.kind === 'me' ? `Tes ${kind}` : `Les ${kind} ${of(who.firstName)}`
      return {
        strong: `${whose} jusqu’à ${until}.`,
        after: `${fridgeThenFreezer ? ' Le frigo d’abord, le congélateur ensuite.' : ''} Ça te va\u202f?`,
      }
    },
    /**
     * Proposé : un seul repas rempli se dit tel quel, « Ce soir, gratin pour vous deux. Ça te va ? » ; un plat par convive s'il y en
     * a deux ; `who` nul (seul au foyer) ne dit pour personne.
     */
    recapOneMeal: (when: string, servings: readonly { dish: string; who: Who | null }[]): Phrase => {
      const forWho = (who: Who) => (who.kind === 'both' ? 'vous deux' : who.kind === 'me' ? 'toi' : who.firstName)
      const served = servings.map(({ dish, who }) => (who === null ? inSentence(dish) : `${inSentence(dish)} pour ${forWho(who)}`))
      return { strong: `${capitalized(when)}, ${served.join(', ')}.`, after: ' Ça te va\u202f?' }
    },
    fits: 'Ça me va',
    change: 'Je change',
    /** Ce qu'un lecteur d'écran lit d'une carte de l'aperçu, pas encore écrite (proposé). */
    proposed: 'proposé',
    weekChanged: { strong: 'La semaine a changé.', after: ' Je refais ma proposition.' },
    /** Proposé : aucune part à placer. */
    nothing: 'Je n’ai rien à placer.',
    /**
     * Proposé : des parts, mais aucun repas à remplir de libre pour elles jusqu'au dernier jour rempli. Popote ne cherche que dans les
     * repas à remplir (les soirs d'un membre sans réglage) : un autre repas vide de la grille n'en est pas un, la phrase dit où il a
     * cherché et où en ajouter.
     */
    noRoom: (until: string): Phrase => ({ strong: `Aucun repas à remplir n’est libre d’ici ${until}.`, after: addMealsToFill }),
    /** Proposé : des parts qui tourneront toutes avant le premier repas à remplir libre ; `before` est leur date, comme dans la bulle. */
    noRoomBefore: (before: string): Phrase => ({ strong: `Aucun repas à remplir n’est libre avant ${before}.`, after: addMealsToFill }),
    /** Proposé : refermer ce qui ne place rien. */
    understood: 'D’accord',
    stamp: 'Semaine prête',
    /**
     * « Je te dirai quand sortir le curry. » : l'article du plat n'est pas connu, la phrase dit « les parts de curry », ou « la part »
     * d'une seule (proposé).
     */
    done: (toTakeOut: { dish: string; count: number } | null): Phrase => ({
      strong: 'C’est posé\u202f!',
      after: toTakeOut === null ? '' : ` Je te dirai quand sortir ${isOne(toTakeOut.count) ? 'la part' : 'les parts'} ${ofDish(toTakeOut.dish)}.`,
    }),
    /** « Il reste 12 parts de chili au congélateur. » Au frigo et sorties : proposé. */
    leftFree: (count: number, dish: string, place: 'taken_out' | 'fridge' | 'freezer') => {
      const where = { taken_out: isOne(count) ? 'sortie' : 'sorties', fridge: 'au frigo', freezer: 'au congélateur' }[place]
      return isOne(count) ? `Il reste une part ${ofDish(dish)} ${where}.` : `Il reste ${count} parts ${ofDish(dish)} ${where}.`
    },
    wontLast: (count: number, dish: string) => (isOne(count) ? `Une part ${ofDish(dish)} ne tiendra pas.` : `${count} parts ${ofDish(dish)} ne tiendront pas.`),
    /** « **2 parts de lasagnes ne tiendront pas.** Je les congèle ? » avec « Congèle-les » et « Non », quand « Congeler » est permis. */
    freezeQuestion: (count: number) => (isOne(count) ? 'Je la congèle\u202f?' : 'Je les congèle\u202f?'),
    dontFreeze: 'Non',
    /** La spec écrit « Le gratin ne se congèle pas. » : l'article du plat n'est pas connu (proposé). */
    notFreezable: 'Ce plat ne se congèle pas.',
    /** Cuites il y a plus de deux jours (§ 4.2) : « Congeler » n'est plus offert, sans que la recette y soit pour rien. */
    tooLateToFreeze: (count: number) => (isOne(count) ? 'Trop tard pour la congeler.' : 'Trop tard pour les congeler.'),
    /** Sorties du congélateur : la raison de la fiche (`meal.ineligible.taken_out`), au pluriel proposé. */
    takenOut: (count: number) =>
      isOne(count) ? 'Elle a déjà été décongelée\u202f: elle ne se recongèle pas.' : 'Elles ont déjà été décongelées\u202f: elles ne se recongèlent pas.',
  },

  /** Changer un repas (§ 5.2) : sa feuille, puis ce que Popote dit du changement ou de son refus. */
  meal: {
    otherDish: 'Un autre plat',
    otherThing: 'Autre chose',
    away: 'Je ne mange pas là',
    /** Proposé : le même choix sur la ligne d'un autre, « Léa ne mange pas là ». */
    awayFor: (firstNames: readonly string[]) => `${list.format(firstNames)} ${firstNames.length === 1 ? 'ne mange' : 'ne mangent'} pas là`,
    forWhom: 'Pour qui\u202f?',
    both: 'Vous deux',
    clear: 'Vider',
    suggestions: ['Resto', 'Sandwich', 'Chez des amis'],
    /** Proposé : le champ du mot libre d'« Autre chose ». */
    word: 'Un mot',
    /** Proposé : la borne du mot libre (celle de l'API), dite avant qu'il ne parte plutôt que coupée au collage. */
    wordTooLong: 'C’est un peu long\u202f: 80 caractères au plus.',
    confirm: 'C’est ça',
    /** Proposé : revenir aux choix de la feuille. */
    back: 'Retour',
    /** Proposé : aucune part libre et bonne pour ce repas. */
    noDish: 'Aucune part libre pour ce repas.',
    /** Proposé : la liste des plats n'a pas pu être lue. */
    dishesUnread: 'Je n’ai pas pu lire les plats.',
    portions: (count: number) => (isOne(count) ? `${count} part` : `${count} parts`),
    /** « **Curry mardi midi.** À sortir lundi soir, du coup. » */
    takeOut: (dish: string, when: string, takeOutWhen: string): Phrase => ({ strong: `${capitalized(dish)} ${when}.`, after: ` À sortir ${takeOutWhen}, du coup.` }),
    /**
     * « **Léa ne mange pas là mardi ?** Sa part de gratin reste au frigo. » Pour moi (« Tu… Ta part ») et pour nous deux (« Vous… Vos
     * parts ») : proposé.
     */
    stays: (who: Who, day: string, dish: string, place: 'fridge' | 'freezer'): Phrase => {
      const where = place === 'fridge' ? 'au frigo' : 'au congélateur'
      if (who.kind === 'both') return { strong: `Vous ne mangez pas là ${day}\u202f?`, after: ` Vos parts ${ofDish(dish)} restent ${where}.` }
      if (who.kind === 'me') return { strong: `Tu ne manges pas là ${day}\u202f?`, after: ` Ta part ${ofDish(dish)} reste ${where}.` }
      return { strong: `${who.firstName} ne mange pas là ${day}\u202f?`, after: ` Sa part ${ofDish(dish)} reste ${where}.` }
    },
    /** Proposé : « Ta part de gratin redevient libre. » */
    released: (who: Who, dish: string): Phrase => {
      if (who.kind === 'both') return { strong: `Vos parts ${ofDish(dish)} redeviennent libres.` }
      if (who.kind === 'me') return { strong: `Ta part ${ofDish(dish)} redevient libre.` }
      return { strong: `La part ${ofDish(dish)} de ${who.firstName} redevient libre.` }
    },
    /** « **Léa vient de changer ce repas.** Regarde, et réessaie. » ; changé de ma main ailleurs, ou par un ancien membre : proposé. */
    changedBy: (firstName: string | null): Phrase => ({
      strong: firstName === null ? 'Ce repas vient de changer.' : `${firstName} vient de changer ce repas.`,
      after: ' Regarde, et réessaie.',
    }),
    /** « **Pas possible pour Léa.** » ; `names` dit « toi » pour moi. */
    notPossibleFor: (names: readonly string[]): Phrase => ({ strong: `Pas possible pour ${list.format(names)}.` }),
    /** « Il n'y a plus de gratin pour Léa. » ; sans le nom du plat : proposé. */
    noneLeft: (dish: string | null, names: readonly string[]): Phrase => ({ strong: `Il n’y a plus ${dish === null ? 'de part' : ofDish(dish)} pour ${list.format(names)}.` }),
    /** La spec écrit « Trop tard pour les lasagnes : » ; l'article du plat n'est pas connu : « les parts de » (proposé). */
    tooLate: (dish: string | null, before: string): Phrase => ({
      strong: `Trop tard pour les parts${dish === null ? '' : ` ${ofDish(dish)}`}\u202f:`,
      after: ` elles sont à manger avant ${before}.`,
    }),
    /** Proposé. */
    passed: { strong: 'Ce repas est passé.' },
    /** Proposé : le serveur refuse ce repas (hors des sept jours, par exemple). */
    impossible: { strong: 'Pas possible pour ce repas.' },
    /** Moi, dans une liste de convives : « Pas possible pour toi et Léa. » */
    me: 'toi',
    /** Déplacer une carte (§ 5.2) : « Déplacer » dans la feuille, puis toucher le repas visé. */
    move: 'Déplacer',
    /** Proposé : Popote demande où va la carte. */
    whereTo: (name: string): Phrase => ({ strong: `${capitalized(name)} va où\u202f?`, after: ' Touche le repas visé.' }),
    /** Proposé : un repas visé ; « Mettre ici » se voit, le moment se lit. */
    moveHereShort: 'Mettre ici',
    moveHere: (day: string, meal: Meal) => `Mettre ici\u202f: ${day}, ${MEAL[meal]}`,
    moveCancel: 'Annuler',
    /** « **Curry mardi midi.** » ; sur un repas occupé, l'échange se dit aussi (proposé) : « **Curry mardi midi**, gratin mercredi soir. » */
    moved: (name: string, when: string, swapped: { name: string; when: string } | null): Phrase =>
      swapped === null ? { strong: `${capitalized(name)} ${when}.` } : { strong: `${capitalized(name)} ${when}`, after: `, ${swapped.name} ${swapped.when}.` },
  },

  /**
   * Rattraper les repas pas notés (§ 5.3). `name` est le prénom du membre dont on rattrape les repas, `null` pour moi. Une part prévue
   * se dit « une part de lasagnes : mangée ? » : l'article et l'accord du plat ne sont pas connus (proposé, la spec écrit « des
   * lasagnes : mangées ? »).
   */
  catchUp: {
    /** Le « Oui » de la bulle 4. */
    open: 'Oui',
    /** Proposé. */
    title: 'Les repas pas notés',
    /** Proposé. */
    titleFor: (name: string) => `Les repas de ${name}`,
    forOther: (name: string) => `Rattraper pour ${name}`,
    /** Proposé, sur le modèle de « Je lis la semaine… ». */
    loading: 'Je regarde les repas…',
    /** Proposé. */
    unread: 'Je n’ai pas pu lire les repas.',
    planned: (when: string, name: string | null, dish: string): Phrase => ({
      strong: `${capitalized(when)}\u202f:`,
      after: ` ${name === null ? 'tu avais' : `${name} avait`} prévu une part ${ofDish(dish)}\u202f: mangée\u202f?`,
    }),
    /** Proposé : ce qu'on avait écrit pour « Autre chose » se rappelle. */
    plannedOther: (when: string, name: string | null, label: string): Phrase => ({
      strong: `${capitalized(when)}\u202f:`,
      after: ` ${name === null ? 'tu avais' : `${name} avait`} prévu «\u202f${label}\u202f». ${name === null ? 'Tu as mangé quoi\u202f?' : `Qu’a mangé ${name}\u202f?`}`,
    }),
    /** « **Mardi midi, tu n'étais pas là :** tu as mangé quoi ? » ; pour l'autre, proposé. */
    away: (when: string, name: string | null): Phrase =>
      name === null
        ? { strong: `${capitalized(when)}, tu n’étais pas là\u202f:`, after: ' tu as mangé quoi\u202f?' }
        : { strong: `${capitalized(when)}, ${name} n’était pas là\u202f:`, after: ` qu’a mangé ${name}\u202f?` },
    /** « **Mardi soir :** tu as mangé quoi ? » ; pour l'autre, proposé. */
    empty: (when: string, name: string | null): Phrase => ({ strong: `${capitalized(when)}\u202f:`, after: name === null ? ' tu as mangé quoi\u202f?' : ` qu’a mangé ${name}\u202f?` }),
    eaten: 'Oui, mangé',
    otherThing: 'Autre chose',
    sayIt: 'Je le dis',
    /** Proposé : la ligne de « Qu'as-tu mangé ? » ouverte sur un repas passé, sous le titre d'« Aujourd'hui » ; pour l'autre, à son nom. */
    sayLine: (when: string, name: string | null = null) =>
      `${capitalized(when)}${name === null ? '' : `, pour ${name}`}\u202f: dis-le-moi, je le note.`,
    nothing: 'Rien',
    forgot: 'Je ne sais plus',
    skipDay: 'Je ne note pas ce jour',
    unskipDay: 'Je le note finalement',
    /** Proposé : le jour que je ne note pas, tant qu'on peut revenir dessus. */
    daySkipped: (day: string) => `${capitalized(day)}\u202f: je ne le note pas.`,
    /** Proposé : le récapitulatif de « Rien ». */
    nothingEaten: (when: string) => `${capitalized(when)}\u202f: rien.`,
    partFate: (dish: string, name: string | null) => (name === null ? `Et ta part ${ofDish(dish)}\u202f?` : `Et la part ${ofDish(dish)} de ${name}\u202f?`),
    fates: { fridge: 'Au frigo', freezer: 'Au congélateur', trash: 'À la poubelle' },
    note: 'Noter',
    back: 'Retour',
    /** Pourquoi un devenir est éteint : la part décongelée et la recette sont de la spec (§ 4.4, critères 39 et 40), les autres proposés. */
    ineligible: {
      taken_out: 'Elle a déjà été décongelée\u202f: elle ne se recongèle pas.',
      to_discard: 'Elle est à jeter.',
      not_freezable: 'La recette ne se congèle pas.',
      freeze_too_late: 'Trop tard pour la congeler.',
      other: 'Pas possible pour cette part.',
    },
    /** « **Je te la mets ce soir ?** » ; pour l'autre, proposé. */
    offer: (when: string, name: string | null) => (name === null ? `Je te la mets ${when}\u202f?` : `Je la mets à ${name} ${when}\u202f?`),
    yes: 'Oui',
    no: 'Non',
    /** « **Mardi est complet.** » */
    complete: (day: string): Phrase => ({ strong: `${capitalized(day)} est complet.` }),
    /** « Il n'y a plus de lasagnes. » */
    noneLeft: (dish: string): Phrase => ({ strong: `Il n’y a plus ${ofDish(dish)}.` }),
    /**
     * Proposé, sur le modèle de « Léa vient de changer ce repas. » : le repas répondu a changé avant la réponse ; `by`, l'autre membre
     * qui l'a changé. « Regarde, et réessaie. » tant qu'il reste à noter.
     */
    changed: (when: string, by: string | null, stillToNote: boolean): Phrase => ({
      strong: by === null ? `${capitalized(when)} vient de changer.` : `${by} vient de changer ${when}.`,
      ...(stillToNote && { after: ' Regarde, et réessaie.' }),
    }),
    /** Proposé : plus aucune carte. */
    done: 'C’est tout rattrapé\u202f!',
    /** Proposé : le seul repas de « Noter ce repas » noté ou passé ; d'autres peuvent rester à rattraper. */
    mealDone: (when: string) => `${capitalized(when)}, c’est fait\u202f!`,
    close: 'Fermer',
  },
  /**
   * La saisie d'« Aujourd'hui » visée sur un repas de la semaine (§ 5.3, § 6, § 6.1) : ses raccourcis, un plat du frigo ou une
   * habitude à ses quantités habituelles, se notent sans Popote. `name` : le membre pour qui l'on note, `null` pour moi.
   */
  say: {
    /**
     * Proposé : à la place de « Je le dis » (« Autre chose » d'une part prévue) quand Popote se repose et que la saisie n'offrirait ni
     * habitude ni plat du frigo, rien qui se note sans elle.
     */
    resting: { strong: 'Je me repose.', after: ' Le reste se notera à mon retour.' } satisfies Phrase,
    /**
     * Proposé, sur le modèle d'« Autre chose ? » (« **Chili :** 480 kcal et 28 g de protéines. Je le note pour ce soir ? ») : « environ »
     * quand les valeurs sont estimées ; sans valeurs (`null`), ce que Popote ne sait pas plutôt que 0 kcal (« Aujourd'hui » § 5.4).
     */
    recap: (label: string, values: { kcal: number; protein: number; estimated: boolean } | null, when: string, name: string | null): Phrase => ({
      strong: `${capitalized(label)}\u202f:`,
      after: `${
        values === null
          ? ' je ne connais pas ses valeurs.'
          : ` ${values.estimated ? 'environ ' : ''}${number.format(values.kcal)} kcal et ${number.format(values.protein)} g de protéines.`
      } Je le note pour ${when}${name === null ? '' : `, pour ${name}`}\u202f?`,
    }),
    note: 'Noter',
    correct: 'Corriger',
    /** « Aujourd'hui » § 8 : le serveur a refusé la saisie. */
    refused: { strong: 'Oups, pas noté.', after: ' Réessaie.' } satisfies Phrase,
  },

  /**
   * Le détail d'un jour (§ 6) : ses jauges, ses trois blocs, la feuille d'une ligne. `name` est le prénom de l'autre membre, `null`
   * pour moi.
   */
  day: {
    title: (day: string) => capitalized(day),
    /** § 16 : le titre d'un jour que je ne note pas le dit. */
    markedTitle: (day: string) => `${capitalized(day)}\u202f: ${dayMarked}`,
    /** Proposé, sur le modèle de « Je lis la semaine… ». */
    loading: 'Je lis la journée…',
    /** Proposé : le nom du groupe de l'interrupteur. */
    whose: 'La journée de',
    blocks: { lunch: 'Midi', dinner: 'Soir', rest: 'Le reste de la journée' },
    /** Proposé : un bloc sans ligne. */
    nothing: 'Rien de noté.',
    /** Un bloc d'un jour à venir, sans ligne ni plat : comme la carte de la semaine. */
    nothingPlanned: 'Rien de prévu.',
    /** Proposé : un repas sans ligne qui a son plat prévu (§ 6 : un jour à venir n'a que ses repas prévus), et l'état de sa part. */
    planned: (dish: string, state: string | null = null) => `Prévu\u202f: ${dish}${state === null ? '' : `, ${state}`}`,
    /** « 150 g », « 1 pot », « 3 pots » : l'unité de l'aliment s'accorde, pas les grammes. */
    quantity: (amount: number, unit: string) => `${number.format(amount)} ${unit === 'g' || isOne(amount) ? unit : pluralOf(unit)}`,
    values: (kcal: number, protein: number) => `${number.format(kcal)} kcal · ${number.format(protein)} g de protéines`,
    /** Une part dont la recette ne permet pas de calculer les valeurs : la ligne ne dit pas « 0 kcal ». */
    valuesUnknown: 'valeurs inconnues',
    /** Proposé : sous les jauges, ce qu'elles ne comptent pas (Aujourd'hui § 5.4 : Popote dit ce qu'elle ne sait pas). */
    notCounted: (labels: readonly string[]) => `Valeurs inconnues, pas comptées\u202f: ${list.format(labels)}.`,
    estimated: 'estimé',
    /** Proposé : les jauges de l'autre sans objectifs, qui se règlent chez lui. */
    noGoals: (name: string) => `${name} n’a pas d’objectifs.`,
    /** Proposé : d'un jour passé, l'autre n'en avait pas ce jour-là (Semaine § 4.5) ; il a pu en régler depuis. */
    noGoalsThatDay: (name: string) => `${name} n’avait pas d’objectifs ce jour-là.`,
    totals: (kcal: number, protein: number) => `Énergie\u202f: ${number.format(kcal)} kcal · Protéines\u202f: ${number.format(protein)} g`,
    add: '+ Ajouter',
    addFor: (name: string) => `Ajouter pour ${name}`,
    noteMeal: 'Noter ce repas',
    sayAway: (name: string | null) => (name === null ? 'Dire ce que tu as mangé' : `Dire ce qu’a mangé ${name}`),
    planMeal: 'Prévoir ce repas',
    /** La feuille d'une ligne. */
    line: {
      grams: 'Grammes',
      /** Proposé. */
      gramsInvalid: 'Entre 0,1 et 5 000 g.',
      count: (unit: string) => `Combien (${unit})\u202f?`,
      fewer: 'Un de moins',
      more: 'Un de plus',
      save: 'Enregistrer',
      remove: 'Retirer',
    },
    /** Proposé : ce que dit l'écran d'une ligne retirée ; « Retiré » d'abord, qui ne s'accorde avec aucun nom. */
    removed: (label: string): Phrase => ({ strong: `Retiré\u202f: ${inSentence(label)}.` }),
    /**
     * `lost` : le repas où la part était prévue et qu'elle ne reprend pas (§ 10) ; pris entre-temps, elle revient libre, et l'écran le
     * dit ; `expired`, elle est sortie et ne tient plus jusque-là, et l'écran dit cette raison-là. `out` : la part venait du congélateur ;
     * elle revient sortie, jamais au congélateur, et se mange jusqu'au jour qu'il porte (§ 6.1), dit comme au Frigo : « à manger demain ».
     */
    restored: (label: string, lost: { moment: string; expired: boolean } | null, out: { offset: number; weekday: string } | null): Phrase => {
      const strong = `Retiré\u202f: ${inSentence(label)}.`
      const until = out === null || out.offset < 0 ? '' : `, à manger ${out.offset > 1 ? 'd’ici ' : ''}${dayWord(out.offset, out.weekday)}`
      if (lost?.expired)
        return { strong, after: ` Je la remets au frigo\u202f: une part sortie ne retourne pas au congélateur. Elle n’est plus prévue ${lost.moment}${until}.` }
      const freed = lost === null ? '' : ` Le repas prévu ${lost.moment} a changé entre-temps\u202f: la part revient libre.`
      if (out === null) return { strong, after: freed || ' La part revient où elle était.' }
      return { strong, after: `${freed} ${lost === null ? 'La part' : 'Elle'} reste sortie${until}.` }
    },
    /** Proposé : le « rien » retiré ; « Retiré : rien. » se lirait « rien n'a été retiré ». */
    nothingRemoved: (meal: Meal): Phrase => ({ strong: `Le ${MEAL[meal]} n’est plus noté.` }),
    discarded: { strong: 'Tu l’as jetée\u202f?' } satisfies Phrase,
    discardedYes: 'Oui',
    discardedNo: 'Non, je l’ai encore',
    /** Proposé. */
    thrown: { strong: 'Jetée.' } satisfies Phrase,
    /** Proposé : le « rien » d'un repas ne se retire pas, le repas a changé ailleurs ; le jour se relit. */
    mealStale: { strong: 'Ce repas a changé entre-temps.', after: ' Le voici à jour.' } satisfies Phrase,
    /** Proposé : la ligne a changé ailleurs ; la feuille montre la ligne à jour. */
    stale: { strong: 'Cette ligne a changé entre-temps.', after: ' La voici à jour.' } satisfies Phrase,
    /** Proposé : les refus d'une ligne. */
    refusals: {
      ligne_non_modifiable: { strong: 'Cette ligne ne se change pas.' },
      saisie_non_derniere: { strong: 'Seule la dernière saisie du repas se retire.' },
      part_plus_disponible: { strong: 'Cette part n’est plus là.' },
      valeurs_connues: { strong: 'Popote connaît déjà les valeurs de cet aliment.' },
    } satisfies Record<string, Phrase>,
    estimate: {
      title: 'C’est une estimation.',
      question: 'Tu as les vraies valeurs\u202f?',
      fine: 'Non, ça ira',
      give: 'Je les donne',
      /** Proposé : l'API ne change pas les valeurs d'une ligne de part ; celles de son plat se corrigent sur sa fiche. */
      portion: 'Ce sont les valeurs de son plat\u202f: elles se corrigent sur sa fiche, dans le Frigo.',
      understood: 'D’accord',
      /** Proposé : « Je les donne » ouvre ce formulaire dans la même feuille ; les champs et leurs erreurs sont ceux du frigo. */
      values: 'Les vraies valeurs',
      kcal: 'Calories (kcal)',
      protein: 'Protéines (g)',
      kcalInvalid: 'De 0 à 5 000 kcal, sans virgule.',
      proteinInvalid: 'De 0 à 500 g.',
    },
  },

  /**
   * La semaine en chiffres (§ 7). `name` est le prénom de l'autre membre, `null` pour moi. Les phrases de Popote sont celles de la table
   * du § 7, une par code de l'API ; un code inconnu n'en a pas.
   */
  review: {
    link: 'Le bilan',
    title: 'Ta semaine',
    titleFor: (name: string) => `La semaine de ${name}`,
    /** Proposé, sur le modèle de « Je lis la semaine… ». */
    loading: 'Je fais les comptes…',
    /** Proposé : le nom du groupe de l'interrupteur. */
    whose: 'Le bilan de',
    period: 'La période',
    periods: { last_7_days: '7 derniers jours', last_28_days: '4 semaines' },
    phrases: {
      no_complete_day: { strong: 'Rien à mesurer encore.', after: ' Note tes repas, et je te montre ta semaine.' },
      few_complete_days: { strong: 'Peu de jours complets\u202f:', after: ' note tes midis, je verrai mieux.' },
      energy_above: { strong: 'Un peu au-dessus en énergie,', after: ' rien de grave.' },
      protein_below: { strong: 'Les protéines,', after: ' il manque un petit quelque chose.' },
      great_week: { strong: 'Belle semaine\u202f!' },
    } satisfies Record<string, Phrase>,
    /** Proposé : les phrases qui disent « tu », au nom de l'autre membre quand on lit son bilan (le § 7 n'a que la forme au « tu »). */
    phrasesFor: (name: string) =>
      ({
        no_complete_day: { strong: 'Rien à mesurer encore.', after: ` Note les repas ${of(name)}, et je te montre sa semaine.` },
        few_complete_days: { strong: 'Peu de jours complets\u202f:', after: ` note les midis ${of(name)}, je verrai mieux.` },
      }) satisfies Record<string, Phrase>,
    /** `goal` : le chiffre, `'variable'` s'il a changé dans la période, `null` sans objectif. */
    energy: (average: number, goal: number | 'variable' | null) =>
      `Énergie\u202f: ${number.format(average)} par jour${goal === null ? '' : `, objectif ${goal === 'variable' ? 'variable' : number.format(goal)}`}`,
    protein: (average: number, goal: number | 'variable' | null) =>
      `Protéines\u202f: ${number.format(average)} g par jour${goal === null ? '' : `, objectif ${goal === 'variable' ? 'variable' : `${number.format(goal)} g`}`}`,
    /** Proposé : mes objectifs réglés après la période, qui n'en avait donc aucun ; pas d'invitation à les régler. */
    goalsFrom: (day: string) => `Tes objectifs comptent à partir de ${day}.`,
    /** Proposé : la période de l'autre sans objectifs ; il a pu en régler depuis. */
    noGoalsThen: (name: string) => `${name} n’avait pas d’objectifs ces jours-là.`,
    inGoals: (days: number, outOf: number, name: string | null) =>
      `${days} ${isOne(days) ? 'jour' : 'jours'} dans ${name === null ? 'tes' : 'ses'} objectifs sur ${outOf} ${isOne(outOf) ? 'jour complet' : 'jours complets'}.`,
    streak: (days: number) => `${days} ${isOne(days) ? 'jour' : 'jours'} de suite`,
    streakLabel: 'Série\u202f: ',
    discarded: (count: number, period: 'last_7_days' | 'last_28_days') =>
      `${count} ${isOne(count) ? 'part jetée' : 'parts jetées'} ${period === 'last_7_days' ? 'cette semaine' : 'ces 4 semaines'}.`,
    /** Un jour incomplet ; la couleur n'est jamais le seul signe. */
    unknown: '?',
    marked: 'je ne note pas',
    /** Les signes des points des 4 semaines, chacun avec son état. */
    legend: 'Légende',
    signs: { inGoals: '✓', outOfGoals: '•', complete: '○', incomplete: '?' },
    /** L'équivalent des colonnes pour un lecteur d'écran. */
    table: {
      caption: (period: 'last_7_days' | 'last_28_days') => (period === 'last_7_days' ? 'Les 7 derniers jours, jusqu’à hier' : 'Les 4 dernières semaines, jusqu’à hier'),
      day: 'Jour',
      energy: 'Énergie',
      protein: 'Protéines',
      state: 'État',
      kcal: (value: number) => `${number.format(value)} kcal`,
      grams: (value: number) => `${number.format(value)} g`,
    },
    /** L'état d'un jour, dans le tableau et la légende des 4 semaines. */
    states: {
      inGoals: (name: string | null) => `complet, dans ${name === null ? 'tes' : 'ses'} objectifs`,
      outOfGoals: (name: string | null) => `complet, hors de ${name === null ? 'tes' : 'ses'} objectifs`,
      complete: 'complet, sans objectif',
      incomplete: 'incomplet',
      marked: 'incomplet, je ne note pas',
    },
  },

  /**
   * « + Manger autre chose en plus » (§ 6.1). Une part reprise se dit « une part de gratin » : l'article et le genre du plat ne sont pas
   * connus (proposé, la spec écrit « Je te mets du gratin ? »).
   */
  eatMore: {
    open: '+ Manger autre chose en plus',
    title: 'Tu as mangé quoi en plus\u202f?',
    fridge: 'Au frigo',
    freezer: 'Au congélateur',
    otherThing: 'Autre chose',
    /** Proposé : ouvre la saisie d'« Aujourd'hui » visée sur ce repas. */
    sayIt: 'Je le dis',
    thaw: 'à décongeler',
    /** Proposé. */
    loading: 'Je regarde le frigo…',
    /** Proposé. */
    unread: 'Je n’ai pas pu lire le frigo.',
    /** Proposé. */
    empty: 'Rien au frigo ni au congélateur.',
    /** Proposé : sur un repas passé, ce qui est au frigo a été cuisiné après lui. */
    allCookedAfter: 'Rien au frigo ni au congélateur qui soit d’avant ce repas.',
    /** Proposé : les deux boutons du compteur d'un plat. */
    more: (dish: string) => `Une part ${ofDish(dish)} en plus`,
    less: (dish: string) => `Une part ${ofDish(dish)} en moins`,
    /** Proposé : passer au récapitulatif. */
    done: 'C’est tout',
    /** « 2 parts de gratin », « 1 part de curry (à décongeler) », « 1 part de poêlée (à décongeler, valeurs inconnues) » */
    item: (count: number, dish: string, marks: { thaw: boolean; unknown: boolean }) => {
      const said = [...(marks.thaw ? ['à décongeler'] : []), ...(marks.unknown ? ['valeurs inconnues'] : [])]
      return `${count} ${isOne(count) ? 'part' : 'parts'} ${ofDish(dish)}${said.length > 0 ? ` (${said.join(', ')})` : ''}`
    },
    /**
     * « **Si j'ai bien compris :** 2 parts de gratin et 1 part de curry (à décongeler), ≈ 1 450 kcal, 70 g de protéines. » ; les
     * valeurs ne comptent que les parts connues (« pour le reste », proposé), et ne se disent pas si aucune ne l'est.
     */
    recap: (items: readonly string[], values: { kcal: number; protein: number; partial: boolean } | null): Phrase => ({
      strong: 'Si j’ai bien compris\u202f:',
      after:
        values === null
          ? ` ${list.format(items)}.`
          : ` ${list.format(items)}, ≈ ${number.format(values.kcal)} kcal, ${number.format(values.protein)} g de protéines${values.partial ? ' pour le reste' : ''}.`,
    }),
    /** « **Il t'en manquera une lundi soir.** », « Il en manquera une à Léa lundi soir. » */
    missing: (when: string, name: string | null): Phrase => ({ strong: name === null ? `Il t’en manquera une ${when}.` : `Il en manquera une à ${name} ${when}.` }),
    note: 'Noter',
    edit: 'Modifier',
    /** « **Je te mets du gratin ?** », avec le repas visé (proposé). */
    replace: (dish: string, when: string) => `Je te mets une part ${ofDish(dish)} ${when}\u202f?`,
    yes: 'Oui',
    later: 'Je verrai',
    /** Proposé. */
    noted: { strong: 'C’est noté.' },
    /** Proposé : une part choisie a changé, ou ne se prend plus, depuis la lecture. */
    changed: { strong: 'Les parts ont changé.', after: ' Regarde, et réessaie.' },
  },

  /** Les trois cas d'une écriture (spec « Aujourd'hui », § 5), jamais confondus. */
  write: {
    pending: 'En attente.',
    checking: 'Je vérifie…',
    uncertain: 'Pas sûr que ce soit noté.',
    verify: 'Vérifier',
    refused: 'Pas noté.',
    retry: 'Réessayer',
  },
} as const
