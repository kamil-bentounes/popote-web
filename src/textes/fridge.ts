// Les phrases du frigo (spec du monde Semaine et Frigo, § 4.3 et § 8), au mot près. Les jours arrivent déjà écrits
// (`src/week/days.ts`) : ce catalogue ne compte aucune date. Les phrases marquées « proposé » manquent à la spec (question posée).
import type { Phrase } from './budget'
import { ofDish, pluralOf } from './today'
import { of, week } from './week'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'
const names = new Intl.ListFormat('fr', { type: 'conjunction' })
const parts = (count: number) => `${count} ${isOne(count) ? 'part' : 'parts'}`
/** « Une part », « 2 parts » : en tête d'une phrase de la bulle, une part s'écrit en lettres. */
const partsInWords = (count: number) => (count === 1 ? 'Une part' : `${count} parts`)
const days = (count: number) => `${count} ${isOne(count) ? 'jour' : 'jours'}`
/** Les symboles de mesure, qui ne prennent jamais de « s ». */
const SYMBOLS = new Set(['g', 'kg', 'mg', 'l', 'dl', 'cl', 'ml'])
/** L'unité des pièces de l'API (« 2 u » d'œufs) : le nombre se dit seul. */
const PIECE = 'u'

export type Place = 'fridge' | 'freezer' | 'pantry'

export const fridge = {
  heading: 'Frigo',
  backToHome: 'Retour à l’accueil',
  /** Proposé, sur le modèle de « Je lis la semaine… ». */
  loading: 'J’ouvre le frigo…',
  /** Le nom des onglets, pour un lecteur d'écran (proposé). */
  places: 'Les coins du frigo',
  place: { fridge: 'Frigo', freezer: 'Congélateur', pantry: 'Placard' },
  dishes: 'Les plats',
  products: 'Les produits',
  /** « Rien au congélateur. » est dans la spec ; le frigo et le placard sont proposés sur son modèle. */
  emptyPlace: { fridge: 'Rien au frigo.', freezer: 'Rien au congélateur.', pantry: 'Rien au placard.' },
  /** Ce que dit la porte, pour un lecteur d'écran : la porte dessinée est muette (proposé). */
  doorSays: (word: string) => `Sur la porte\u202f: ${word}`,
  seeWeek: 'Voir la semaine',
  /**
   * « 4 pots », « 1,5 pot », « 200 g » : une unité d'un mot s'accorde à sa quantité ; un symbole, ou une unité de plusieurs mots, non.
   * Nulle pour les pièces : « Œuf 2 ».
   */
  unit: (amount: number, unit: string): string | null => {
    if (unit.toLowerCase() === PIECE) return null
    return isOne(amount) || SYMBOLS.has(unit.toLowerCase()) || !/^\p{L}+$/u.test(unit) ? unit : pluralOf(unit)
  },
  toCheck: 'à vérifier',

  door: {
    empty: 'Vide',
    portions: parts,
    singleDish: (count: number, dish: string) => `${parts(count)} ${ofDish(dish)}`,
    dishes: (count: number) => `${count} ${isOne(count) ? 'plat' : 'plats'}`,
    toTakeOut: (count: number) => `${count} à sortir`,
    toDiscard: (count: number) => `${count} à jeter`,
  },

  /** Les mots de l'urgence (§ 4.3), les mêmes partout. */
  urgency: {
    daysLeft: (count: number) => `encore ${days(count)}`,
    last_day_tomorrow: 'demain dernier délai',
    eat_today: 'à manger aujourd’hui',
    to_discard: 'à jeter',
    freezerUntil: (date: string) => `avant le ${date}`,
    finishWithin: (count: number) => `à finir sous ${days(count)}`,
    taken_out_today: 'sortie aujourd’hui, à manger demain',
    taken_out_yesterday: 'sortie hier, à manger aujourd’hui',
  },

  /** Une carte de plat : « 4 parts », puis ses étiquettes « 1 à jeter », « 2 à sortir mardi soir ». */
  card: {
    portions: parts,
    /** Un plat qui n'a plus que des parts à jeter : son compte le dit, une fois. */
    allToDiscard: (count: number) => `${parts(count)} à jeter`,
    toDiscard: (count: number) => `${count} à jeter`,
    toTakeOut: (count: number, when: string) => `${count} à sortir ${when}`,
  },

  /**
   * La fiche d'un plat (§ 9) : « Cuisinées dimanche 15 », « À manger avant jeudi », puis un jeton par part. Le nom de la liste,
   * le titre d'attente, « Fermer » et les phrases d'un plat illisible ou disparu sont proposés.
   */
  dish: {
    untitled: 'Un plat',
    close: 'Fermer',
    portions: 'Les parts',
    /** Le participe s'accorde aux parts du plat : « Cuisinée dimanche 15 » quand il n'en reste qu'une. */
    cooked: (day: string, count: number) => `${isOne(count) ? 'Cuisinée' : 'Cuisinées'} ${day}`,
    bought: (date: string, count: number) => `${isOne(count) ? 'Achetée' : 'Achetées'} le ${date}`,
    eatBefore: (weekday: string) => `À manger avant ${weekday}`,
    eatBeforeDate: (date: string) => `À manger avant le ${date}`,
    /** Ce qu'un lecteur d'écran lit d'un jeton : « Une part dressée pour Léa, 255 g, 380 kcal, 22 g de protéines, sortie ». */
    forMember: (name: string) => `Une part dressée pour ${name}`,
    forAnyone: 'Une part',
    forUnnamed: 'Une part dressée pour un membre sans prénom',
    grams: (grams: string) => `${grams} g`,
    kcal: (kcal: string) => `${kcal} kcal`,
    protein: (grams: string) => `${grams} g de protéines`,
    /** Les valeurs en petit, sur le jeton : « 480 kcal, 28 g ». */
    values: (kcal: string, protein: string) => `${kcal} kcal, ${protein} g`,
    /** Une part rangée sans les valeurs de sa recette : l'API compte 0, le jeton ne l'écrit pas. */
    unknownValues: 'valeurs inconnues',
    state: { freezer: 'au congélateur', taken_out: 'sortie', to_discard: 'à jeter' },
    /** `owner` : le prénom du membre dont c'est le repas ; nul pour le mien ou pour un membre sans prénom, comme `fromMeal`. */
    planned: (meal: string, owner: string | null) => (owner === null ? `prévue ${meal}` : `prévue ${meal} pour ${owner}`),
    gone: 'Ce plat n’est plus là.',
    unread: 'Je n’ai pas pu lire ce plat.',
    offline: 'Je la lirai quand le réseau revient.',
    retry: 'Réessayer',
  },

  /**
   * Les gestes de la fiche (§ 9, § 10). « Moins », « Plus », « Retour », les singuliers, « Je la retire de mardi soir. » (ce qu'un
   * geste vide, dit avant), ce que dit « Annuler », le refus d'un geste dont les parts ont changé, et tous les mots de « Corriger » sauf
   * « Corriger », « Il y en a moins » et « Vous deux » sont proposés.
   */
  gestures: {
    /** Le nom du bouton qui ouvre chaque étape : un geste, puis ce que « Corriger quoi ? » offre. */
    name: {
      eat: 'En manger une',
      take_out: 'Sortir',
      freeze: 'Congeler',
      discard: 'Jeter',
      ate_expired: 'Je l’ai mangée',
      correct: 'Corriger',
      cooked_on: 'Le jour de cuisson',
      for_person_id: 'Pour qui',
      remove: 'Il y en a moins',
    },
    correctWhat: 'Corriger quoi\u202f?',
    /** La question de chaque correction, au-dessus de ses réponses ; « Cuisinée quel jour ? » s'accorde aux parts corrigées. */
    target: (field: 'cooked_on' | 'for_person_id', count: number) =>
      field === 'cooked_on' ? `${isOne(count) ? 'Cuisinée' : 'Cuisinées'} quel jour\u202f?` : 'Pour qui\u202f?',
    forEveryone: 'Vous deux',
    forUnnamed: 'Un membre sans prénom',
    howMany: 'Combien\u202f?',
    /** Proposé : « Combien ? » n'a pas pu lire les parts que le geste prendrait. */
    unread: 'Je n’ai pas pu choisir les parts.',
    /** Proposé : les parts ont changé depuis la lecture de la fiche, plus aucune ne se prête au geste. */
    noneLeft: 'Plus aucune part ne s’y prête.',
    less: 'Moins',
    more: 'Plus',
    back: 'Retour',
    confirm: {
      /** Proposé : le repas visé se dit sur le bouton, « Manger 2 parts ce soir ». */
      eat: (count: number, meal: 'lunch' | 'dinner') => `Manger ${parts(count)} ${meal === 'lunch' ? 'ce midi' : 'ce soir'}`,
      take_out: (count: number) => `Sortir ${parts(count)}`,
      freeze: (count: number) => `Congeler ${parts(count)}`,
      discard: (count: number) => `Jeter ${parts(count)}`,
      correct: (count: number) => `Corriger ${parts(count)}`,
      remove: (count: number) => `Retirer ${parts(count)}`,
    },
    /** `fromMeals` : les repas quittés, chacun avec sa préposition (`fromMeal`). */
    leaves: (count: number, fromMeals: string) => `Je ${isOne(count) ? 'la' : 'les'} retire ${fromMeals}.`,
    askRelease: (count: number, fromMeals: string) => `Je ${isOne(count) ? 'la' : 'les'} retire ${fromMeals}\u202f?`,
    /**
     * Un repas quitté, dit pour qui il était (§ 9 de la spec Semaine) : « de mardi soir » (le mien), « du mardi soir de Léa » ;
     * « de votre mardi soir » quand il était aussi le mien (proposé). Hier, aujourd'hui et demain se disent comme les jetons des
     * parts (`relative`) : « de ce soir », « du repas de ce soir de Léa », « de votre repas de demain soir » (proposé).
     */
    fromMeal: (moment: string, relative: boolean, others: readonly string[], mine: boolean) => {
      // « hier » s'élide, lui (`of` ne le fait jamais devant un « h ») : « d’hier soir ».
      const ofMoment = moment.startsWith('hier') ? `d’${moment}` : `de ${moment}`
      if (others.length === 0) return ofMoment
      const meal = relative ? `repas ${ofMoment}` : moment
      return mine ? `de votre ${meal}` : `du ${meal} ${of(names.format(others))}`
    },
    release: 'Oui',
    /** « Je l'ai mangée » d'une part liée à un repas passé pas noté : la question de la bulle (§ 4.4, règle 3). */
    ateOn: (meal: string) => `Tu l’as mangée ${meal}\u202f?`,
    ateYes: 'Oui',
    /**
     * Proposés : une part à jeter liée à aucun repas se note sur l'un des repas pas notés des 7 derniers jours, les plus récents
     * d'abord ; à jeter depuis 7 jours ou plus, « Il y a plus longtemps » la retire sans repas.
     */
    ateWhen: 'Tu l’as mangée quand\u202f?',
    ateEarlier: 'Il y a plus longtemps',
    allNoted: 'Tous tes repas de la semaine sont notés.',
    /** Proposé : des repas restent pas notés, mais tous d'avant le plat ; une part mangée à un repas déjà noté se dit sur ce repas. */
    noneSince: 'Aucun repas pas noté depuis que ce plat est là. Mangée à un repas déjà noté\u202f? Change ce repas dans Semaine.',
    /** Proposé : le repas où noter les parts (celui d'« Aujourd'hui », ou les repas pas notés) n'a pas pu se lire. */
    unreadMeals: 'Je n’ai pas pu lire tes repas.',
    keep: (count: number) => `Non, je ${isOne(count) ? 'la' : 'les'} ressortirai`,
    /** Proposé : la part sortie pour un membre sans prénom ; à moi ou à l'autre, c'est la question du rattrapage (§ 4.6). */
    placeUnnamed: (when: string) => `Je la mets ${when}\u202f?`,
    done: {
      /** Le mot de « Mangé » sur l'accueil. */
      eat: { strong: 'Bon appétit\u202f!' } satisfies Phrase,
      /** Proposé : notée sur un repas passé, la part n'est pas comptée comme jetée. */
      ate_expired: { strong: 'C’est noté.' } satisfies Phrase,
      discard: (): Phrase => ({ strong: 'Merci\u202f!', after: ' Frigo propre.' }),
      take_out: (count: number): Phrase => ({ strong: isOne(count) ? 'Une part sortie\u202f!' : `${count} parts sorties\u202f!` }),
      /** `date` nulle : la fiche relue ne montre plus ces parts (l'autre membre les a déjà touchées), la date ne se dit pas. */
      freeze: (count: number, date: string | null): Phrase => ({
        strong: `${partsInWords(count)} au congélateur.`,
        after: date === null ? '' : ` ${isOne(count) ? 'Bonne' : 'Bonnes'} avant le ${date}.`,
      }),
      correct: { strong: 'C’est corrigé.' } satisfies Phrase,
      /** Retirées, les parts ne sont pas comptées comme jetées : la phrase ne dit pas « Merci ! Frigo propre. ». */
      remove: (count: number): Phrase => ({ strong: `${partsInWords(count)} ${isOne(count) ? 'retirée' : 'retirées'}.` }),
    },
    undo: 'Annuler',
    /**
     * Une part rendue retrouve le repas qu'elle quittait, sauf s'il a changé entre-temps : elle revient alors libre, et l'écran le dit
     * (§ 10). `lost` : ces repas, un par part ; `fromMeals` : les mêmes, chacun avec sa préposition (`fromMeal`).
     */
    undone: (lost: number, fromMeals: string, notRestored: number): Phrase => ({
      strong: 'Annulé.',
      after:
        (lost > 0
          ? ` ${partsInWords(lost)} ${isOne(lost) ? 'revient libre' : 'reviennent libres'}\u202f: ${isOne(lost) ? 'le repas' : 'les repas'} ${fromMeals} ${
              isOne(lost) ? 'a changé' : 'ont changé'
            } entre-temps.`
          : '') +
        (notRestored > 0 ? ` ${isOne(notRestored) ? 'Une part avait changé\u202f: je la laisse.' : `${notRestored} parts avaient changé\u202f: je les laisse.`}` : ''),
    }),
    tooLate: { strong: 'Trop tard pour annuler.' } satisfies Phrase,
    changed: { strong: 'Les parts ont changé.', after: ' Rien n’est fait\u202f: voici la fiche à jour.' } satisfies Phrase,
    /** Proposés : le repas visé a changé depuis la lecture, ou il est déjà noté « rien ». */
    mealChanged: { strong: 'Le repas a changé.', after: ' Rien n’est fait\u202f: voici la fiche à jour.' } satisfies Phrase,
    mealNoted: { strong: 'Ce repas est déjà noté.', after: ' Rien n’est fait.' } satisfies Phrase,
    cookedAfter: { strong: 'Ce plat n’était pas encore là à ce repas.', after: ' Rien n’est fait.' } satisfies Phrase,
    /** Les trois cas d'une écriture, avec les textes d'« Aujourd'hui » (§ 16). */
    write: { pending: 'En attente.', uncertain: 'Pas sûr que ce soit noté.', refused: 'Pas noté.', retry: 'Réessayer' },
  },

  /** Ajouter (§ 11). Les libellés des champs, des erreurs et du bouton « Envoyer » sont proposés : la spec ne les écrit pas. */
  add: {
    open: 'Ajouter',
    title: 'Ajouter',
    tiles: { say: 'Le dire', photo: 'Photo du frigo', label: 'Une étiquette', ready: 'Un plat tout prêt', hand: 'À la main' },
    back: 'Retour',
    say: {
      label: 'Ce que tu ranges',
      hint: 'Par exemple\u202f: j’ai acheté 2 pizzas surgelées et 4 pots de skyr.',
      send: 'Envoyer',
      /** Proposé : seule la voix manque, la phrase écrite se lit déjà. */
      voiceLater: 'Pour l’instant, écris-le\u202f: la voix viendra plus tard.',
      notUnderstood: 'Je n’ai pas compris ce que tu ranges. Dis-le autrement\u202f?',
      unavailable: { strong: 'Popote ne répond pas.', after: ' Ajoute à la main, ou réessaie dans un moment.' } satisfies Phrase,
    },
    /** Popote ne sait pas encore lire une phrase ou une photo (`503 pas_encore_possible`) : réessayer n'y changerait rien. */
    notYet: { strong: 'Ce n’est pas encore possible.', after: ' Ajoute à la main.' } satisfies Phrase,
    /** Proposé : Popote se repose (P9) ; « Le dire » et les photos s'éteignent, « À la main » et « Un plat tout prêt » restent. */
    resting: { strong: 'Je me repose.', after: ' Tu peux l’ajouter à la main.' } satisfies Phrase,
    /** La photo (§ 11.2). Proposés : le choix de ce qu'on photographie, ses deux boutons, et l'illisible d'un ticket de caisse. */
    photo: {
      kind: 'Ce que tu photographies',
      inside: 'Le frigo, le congélateur ou le placard',
      receipt: 'Un ticket de caisse',
      take: 'Prendre la photo',
      retake: 'Reprendre',
      looking: 'Je regarde…',
      provider:
        'Popote ne garde pas la photo\u202f: elle est réduite sur ton appareil, puis effacée après la lecture. Le fournisseur du modèle, lui, peut garder un contenu signalé jusqu’à 2 ans, aux États-Unis.',
      unreadable: {
        inside: { strong: 'Je ne vois pas bien.', after: ' Reprends la photo, porte grande ouverte.' },
        receipt: { strong: 'Je ne vois pas bien.', after: ' Reprends la photo, le ticket bien à plat.' },
      } satisfies Record<'inside' | 'receipt', Phrase>,
      tooHeavy: { strong: 'Cette photo est trop lourde.', after: ' Reprends-en une plus petite.' } satisfies Phrase,
      quota: { strong: 'Plus de photos pour le moment.', after: ' Ajoute à la main, ou reviens plus tard.' } satisfies Phrase,
    },
    /** Une étiquette (§ 11.3) : les valeurs se relisent comme dans « Aujourd'hui » (§ 5.6). Proposés : la prise de photo et l'illisible. */
    label: {
      take: 'Photographier l’étiquette',
      unreadable: {
        strong: 'Je n’arrive pas à lire cette étiquette.',
        after: ' Reprends-la, le tableau des valeurs bien en face.',
      } satisfies Phrase,
      keep: 'Garder',
    },
    ticket: {
      understood: 'Si j’ai bien compris\u202f:',
      kept: { strong: 'Gardé.', after: ' Combien tu en as\u202f?' } satisfies Phrase,
      seen: (count: number): Phrase => ({ strong: `J’en vois ${count}.`, after: ' Coche ce qui est juste.' }),
      checkAll: 'Tout cocher',
      sure: 'vu',
      guess: (name: string) => `deviné\u202f: ${name}\u202f?`,
      alreadyThere: 'déjà là',
      /** Le bouton final d'une photo suit le compte des lignes cochées : « Ajouter 6 produits », « Ajouter 1 produit ». */
      addProducts: (count: number) => `Ajouter ${count} ${isOne(count) ? 'produit' : 'produits'}`,
      removeProduct: 'Enlever ce produit',
      truncated: { strong: 'Trop de choses d’un coup\u202f:', after: ' je n’en garde que 30.' } satisfies Phrase,
      /** Proposé : la phrase que Popote n'a pas lue, rappelée au-dessus de la ligne à écrire à la main. */
      written: (text: string) => `Tu avais écrit\u202f: «\u202f${text}\u202f»`,
      toStore: 'À ranger',
      inPantry: 'Dans le placard',
      store: 'Ranger',
      edit: 'Modifier',
      addForgotten: '+ Ajouter ce que j’ai oublié',
      checked: (name: string) => `Ranger ${name}`,
      remove: (name: string) => `Enlever ${name}`,
      /** Proposé : une ligne encore sans nom se nomme par sa place (« Ranger la ligne 2 »), sans quoi sa case se lirait « Ranger », comme le bouton final. */
      unnamed: (position: number) => `la ligne ${position}`,
      unnamedGroup: (position: number) => `Ligne ${position}`,
      removeShort: 'Enlever',
      parts,
      howMany: 'Combien\u202f?',
      estimated: 'estimé',
      known: 'connu',
      /** « ≈ 850 kcal, 34 g par part » : le « ≈ » dit une valeur estimée. */
      perPart: (kcal: string, protein: string, estimated: boolean) => `${estimated ? '≈ ' : ''}${kcal} kcal, ${protein} g par part`,
      change: (name: string, place: string) => `${name}, ${place}\u202f:`,
      finished: 'fini',
      notFound: (name: string) => `pas trouvé\u202f: ${name}\u202f?`,
      changed: { strong: 'Quelque chose a changé entre-temps.', after: ' Rien n’est rangé\u202f: relis les lignes à jour.' } satisfies Phrase,
    },
    field: {
      name: 'Nom',
      kind: 'Ce que c’est',
      dish: 'Des parts',
      product: 'Un produit',
      place: 'Où',
      parts: 'Combien de parts\u202f?',
      quantity: 'Combien\u202f?',
      unit: 'Unité',
      unitHint: 'g, pot, paquet…',
      bestBefore: 'Bon jusqu’au',
      kcal: 'Calories par part (kcal)',
      protein: 'Protéines par part (g)',
      values: 'Ces valeurs sont',
      read: 'lues sur l’étiquette',
      estimatedValues: 'estimées',
      left: 'Il en reste',
      leftHint: '0\u202f: il est fini.',
    },
    error: {
      name: 'Écris son nom.',
      parts: 'De 1 à 50 parts.',
      quantity: 'De 0,1 à 100 000.',
      unitWithoutQuantity: 'Dis combien, avec l’unité.',
      /** Proposé : sur la fiche d'un produit, l'unité est fixée et ne s'écrit pas. */
      quantityMissing: 'Dis combien.',
      left: 'De 0 à 100 000.',
      kcal: 'De 0 à 5 000 kcal, sans virgule.',
      protein: 'De 0 à 500 g.',
      pastDate: 'Cette date est passée.',
      yearDigits: 'L’année s’écrit en 4 chiffres.',
    },
    /** Le lieu, dans la ligne d’un produit changé : « Café, placard : ». */
    placeInLine: { fridge: 'frigo', freezer: 'congélateur', pantry: 'placard' },
    stored: (estimatedDishes: string | null): Phrase => ({
      strong: 'C’est rangé\u202f!',
      after: estimatedDishes === null ? '' : ` ${estimatedDishes}\u202f: photographie l’étiquette si tu veux les vraies valeurs.`,
    }),
    /** Le nom d'un produit ne dit pas son nombre (« café », « œufs ») : la question s'en passe, là où la spec écrit « Je le mets… ». */
    shoppingOffer: (label: string): Phrase => ({ strong: `Plus ${ofDish(label)}.`, after: ' Sur la liste de courses\u202f?' }),
    yes: 'Oui',
    no: 'Non',
    onList: (label: string) => `${label}\u202f: sur la liste de courses.`,
    close: 'Fermer',
  },

  /** La feuille d'un produit (§ 11.4). Tout est proposé, sauf « Fini », « Annuler », « Enregistrer » et la question des courses. */
  product: {
    loading: 'Je cherche ce produit…',
    offline: 'Je le lirai quand le réseau revient.',
    gone: 'Ce produit n’est plus là.',
    unavailable: { strong: 'Popote ne répond pas.', after: ' Réessaie dans un moment.' } satisfies Phrase,
    toCheck: 'Sa date est passée\u202f: à vérifier.',
    name: 'Nom',
    quantity: 'Combien\u202f?',
    inUnit: (unit: string) => `En ${unit}.`,
    less: 'Un de moins',
    more: 'Un de plus',
    place: 'Où',
    dueOn: 'Bon jusqu’au',
    save: 'Enregistrer',
    finish: 'Fini',
    /** Sans accord, comme la question des courses : « Œufs : c'est fini. », « Annulé. Œufs : de retour. » */
    finished: (label: string): Phrase => ({ strong: `${label}\u202f: c’est fini.` }),
    undone: (label: string): Phrase => ({ strong: 'Annulé.', after: ` ${label}\u202f: de retour.` }),
    changed: { strong: 'Ce produit a changé entre-temps.', after: ' Rien n’est enregistré\u202f: le voici à jour.' } satisfies Phrase,
    noRefreeze: { strong: 'Il a été décongelé\u202f:', after: ' il ne retourne pas au congélateur.' } satisfies Phrase,
    close: 'Fermer',
  },

  /** Le repas d'une question, toujours avec le nom du jour : « mercredi soir », même pour hier (§ 4.4, règle 3). */
  mealOn: (weekday: string, meal: 'lunch' | 'dinner') => `${weekday} ${meal === 'lunch' ? 'midi' : 'soir'}`,

  /** La bulle (§ 8) : les textes de l'accueil, repris au mot près. */
  bubble: {
    /** `since` : le jour (« 17 décembre »), ou `null` pour aujourd'hui, que sa date ferait lire comme un autre jour. */
    discard: (count: number, dish: string, since: string | null, thawed: boolean): Phrase => ({
      strong: `${partsInWords(count)} ${ofDish(dish)}`,
      after: ` ${thawed ? 'décongelée' : 'périmée'}${isOne(count) ? '' : 's'} depuis ${since === null ? 'aujourd’hui' : `le ${since}`}\u202f: à jeter.`,
    }),
    /**
     * La seconde phrase et le pluriel sont proposés : la question seule ne dit pas de quelle part on parle. `owner` : le prénom de
     * l'autre membre quand la part attend un repas à lui (l'API sert la même chose à faire aux deux) ; nul pour soi.
     */
    askEaten: (count: number, dish: string, when: string, owner: string | null): Phrase => {
      if (owner === null)
        return isOne(count)
          ? { strong: `Tu l’as mangée ${when}\u202f?`, after: ` Ta part ${ofDish(dish)} est à jeter.` }
          : { strong: `Tu les as mangées ${when}\u202f?`, after: ` Tes ${count} parts ${ofDish(dish)} sont à jeter.` }
      const who = week.capitalized(owner)
      return isOne(count)
        ? { strong: `${who} l’a mangée ${when}\u202f?`, after: ` Sa part ${ofDish(dish)} est à jeter.` }
        : { strong: `${who} les a mangées ${when}\u202f?`, after: ` Ses ${count} parts ${ofDish(dish)} sont à jeter.` }
    },
    /** « Sors une part… » au singulier est proposé. */
    takeOut: (count: number, dish: string, when: string): Phrase => ({ strong: `Sors ${count === 1 ? 'une part' : `${count} parts`} ${ofDish(dish)} pour ${when}.` }),
    /**
     * « Tu n’as rien mangé. » et le pluriel sont proposés. « Autre chose », pas « dehors » : un plat du frigo se mange à la maison.
     * `owner` : comme pour `askEaten`.
     */
    askFate: (count: number, dish: string, noted: 'eaten_other' | 'nothing_eaten' | null, owner: string | null): Phrase => {
      if (owner === null)
        return {
          strong: isOne(count) ? `Et ta part ${ofDish(dish)}\u202f?` : `Et tes ${count} parts ${ofDish(dish)}\u202f?`,
          after: noted === null ? '' : { eaten_other: ' Tu as mangé autre chose.', nothing_eaten: ' Tu n’as rien mangé.' }[noted],
        }
      const who = week.capitalized(owner)
      return {
        strong: `${isOne(count) ? 'Et la part' : `Et les ${count} parts`} ${ofDish(dish)} ${of(owner)}\u202f?`,
        after: noted === null ? '' : { eaten_other: ` ${who} a mangé autre chose.`, nothing_eaten: ` ${who} n’a rien mangé.` }[noted],
      }
    },
    /** L'autre membre, quand son prénom manque ou n'est pas encore lu (proposé). */
    otherMember: 'l’autre membre',
    eatToday: (count: number, dish: string): Phrase => ({ strong: `${parts(count)} ${ofDish(dish)}`, after: ' à manger aujourd’hui.' }),
    /** « Je la mange ce soir », « Je la mange ce midi » : le repas que montre l'accueil. */
    eatNow: (meal: 'lunch' | 'dinner') => `Je la mange ${meal === 'lunch' ? 'ce midi' : 'ce soir'}`,
    /** À la place de « Je la mange ce soir », quand mon repas du moment est déjà noté. */
    alreadyNoted: (meal: 'lunch' | 'dinner') => `Ton ${meal === 'lunch' ? 'midi' : 'soir'} est déjà noté.`,
    /** Proposé : « Au frigo », sans repas vide où la remettre. */
    staysInFridge: (dish: string): Phrase => ({ strong: `Ta part ${ofDish(dish)} reste au frigo.` }),
    /** Proposé : les parts ont changé entre la lecture et l'appui. */
    changed: { strong: 'Ça a changé.', after: ' Rien n’est fait.' } satisfies Phrase,
    /**
     * Le compte de la porte, frigo et congélateur ensemble : « en réserve », que « au frais » ferait lire « au frigo ». « Une part en
     * réserve. », « Aucune part en réserve. » et « Le frigo est vide. » sont proposés. La porte ne compte que les parts : sans part, le
     * frigo n'est vide que si son étagère des produits l'est aussi.
     */
    allFresh: (count: number, hasProducts: boolean, nothingToTakeOut: boolean): Phrase => {
      if (count === 0) return { strong: hasProducts ? 'Aucune part en réserve.' : 'Le frigo est vide.', after: nothingToTakeOut ? ' Rien à sortir.' : '' }
      return { strong: count === 1 ? 'Une part en réserve.' : `${count} parts en réserve.`, after: nothingToTakeOut ? ' Rien à sortir.' : ' Rien à jeter\u202f!' }
    },
  },
} as const
