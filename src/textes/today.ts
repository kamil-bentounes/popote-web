import type { Phrase } from './budget'
import type { Who } from './week'

// Textes du parcours « Aujourd'hui » (spec `2026-11-13-parcours-aujourdhui-design.md`), au mot près. Les noms des plats et les
// prénoms viennent de l'API (P1) : ce catalogue ne calcule ni le jour ni le moment.
type Meal = 'lunch' | 'dinner'

const moment = { lunch: 'ce midi', dinner: 'ce soir' } as const satisfies Record<Meal, string>
const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1)
const plurals = new Intl.PluralRules('fr')
const number = new Intl.NumberFormat('fr-FR')
const list = new Intl.ListFormat('fr', { type: 'conjunction' })
// Les valeurs nutritives, au dixième comme l'API les donne.
const tenth = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
/** « 1 part », « 1 200 parts » */
const counted = (count: number, one: string, many: string) => `${number.format(count)} ${plurals.select(count) === 'one' ? one : many}`
const single = (count: number) => plurals.select(count) === 'one'
/** « une part », « 2 parts » : la bulle dit « une » en toutes lettres. */
const portions = (count: number) => (single(count) ? 'une part' : `${number.format(count)} parts`)

/** « lasagnes », « soupe de potiron » : le nom d'un plat ou d'un aliment au milieu d'une phrase, sans sa majuscule ; un sigle la garde. */
export const inSentence = (name: string) => (/^\p{Lu}{2}/u.test(name) ? name : name.charAt(0).toLocaleLowerCase('fr') + name.slice(1))
/**
 * Le « de » s'élide devant une voyelle ; devant un « y », seulement quand une consonne le suit (« d’Yves ») : suivi d'une voyelle, il se
 * prononce comme une consonne (« de yaourt », « de Yaël »). Le « h », muet ou aspiré selon le mot, se décide à chaque phrase.
 */
export const elides = (word: string) => /^(?:[aeiouàâäéèêëîïôöùûüœ]|y(?![aeiouàâäéèêëîïôöùûü]))/i.test(word)
/** « de granola », « d’ananas » : le nom d'un aliment dans une phrase. */
const of = (name: string) => {
  const lower = inSentence(name)
  return /^[aeiouhàâäéèêëîïôöùûü]/i.test(lower) ? `d’${lower}` : `de ${lower}`
}
/** « de lasagnes », « d’omelette » : un plat dans une phrase, ici comme dans la Semaine ; jamais élidé devant un « h », souvent aspiré (« de hachis »). */
export const ofDish = (dish: string) => {
  const lower = inSentence(dish)
  return elides(lower) ? `d’${lower}` : `de ${lower}`
}
/** Le pluriel d'une unité d'aliment (« pot », « tranche ») ; « s », « x » et « z » ne changent pas. */
export const pluralOf = (unit: string) => (/[sxz]$/.test(unit) ? unit : `${unit}s`)

/**
 * Un repas où une part annulée était prévue, qui a pris autre chose entre-temps : « demain soir » (`moment`, `offset` jours après
 * aujourd'hui) et à qui il était ; `who` nul quand le foyer n'a pas pu se lire.
 */
export type ChangedMeal = { moment: string; offset: number; who: Who | null }

/** « le repas de demain soir de Léa », « ton lundi midi », « votre repas d’hier soir » */
function changedMeal({ moment, offset, who }: ChangedMeal): string {
  const meal = Math.abs(offset) > 1 ? moment : `repas ${offset === -1 ? 'd’' : 'de '}${moment}`
  switch (who?.kind) {
    case 'me':
      return `ton ${meal}`
    case 'both':
      return `votre ${meal}`
    case 'other':
      return `le ${meal} ${elides(who.firstName) ? 'd’' : 'de '}${who.firstName}`
    default:
      return `le ${meal}`
  }
}

/** « 160 kcal, 2 g prot. », sans ce qui n'est pas connu ; vide si rien ne l'est. */
const nutrients = (kcal: number | null, protein: number | null) =>
  [kcal === null ? null : `${tenth.format(kcal)} kcal`, protein === null ? null : `${tenth.format(protein)} g prot.`].filter((part) => part !== null).join(', ')

const MISSING: Readonly<Record<number, string>> = { 1: 'une chose', 2: 'deux choses', 3: 'trois choses' }
const UNITS = { piece: ['pièce', 'pièces'], portion: ['portion', 'portions'] } as const

// Ce que la bulle dit d'une écriture, la note d'un repas comme la chose à faire (§ 4.2 et § 5).
const waitingForNetwork = { strong: 'Part dès que le réseau revient.', after: ' Je le garde d’ici là.' } satisfies Phrase
const didNotWork = { strong: 'Oups, ça n’a pas marché.', after: ' Réessaie.' } satisfies Phrase
const undone = { strong: 'C’est annulé.' } satisfies Phrase

export const today = {
  /** § 12 : le titre de l'écran, masqué à l'œil. */
  heading: 'Aujourd’hui',
  /** § 9 : sur PC, le nom en haut à gauche de l'accueil. */
  brand: 'Popote',
  /** § 4.1 : « 1 jour », « 7 jours » ; la série ne se lit pas seule, d'où son nom pour un lecteur d'écran. */
  streak: {
    label: 'Série\u202f: ',
    days: (days: number) => `${days} ${plurals.select(days) === 'one' ? 'jour' : 'jours'}`,
  },
  settings: 'Réglages',

  /** § 4.2 : la salutation ; « Bonjour » de 5 h à 18 h, « Bonsoir » ensuite, au moment que dit l'API. */
  greeting: {
    hello: { daytime: 'Bonjour', evening: 'Bonsoir' },
    planned: (hello: string, name: string, meal: Meal, dish: string): Phrase => ({ strong: `${hello} ${name}\u202f!`, after: ` ${capitalized(moment[meal])}, c’est ${inSentence(dish)}.` }),
    nothingPlanned: (hello: string, name: string, meal: Meal): Phrase => ({ strong: `${hello} ${name}\u202f!`, after: ` Rien au menu ${moment[meal]}.` }),
    /** Proposé : le repas du moment est déjà noté, la ligne dit « Mangé. », « Noté. » ou « Ajouté. » ; rien sur le plat. */
    noted: (hello: string, name: string): Phrase => ({ strong: `${hello} ${name}\u202f!` }),
    /** Proposé : « pas là » est prévu, jamais « rien au menu » (cas 59). */
    away: (hello: string, name: string, meal: Meal): Phrase => ({ strong: `${hello} ${name}\u202f!`, after: ` Tu ne manges pas là ${moment[meal]}.` }),
    otherAte: (hello: string, name: string, meal: Meal, dish: string, other: string): Phrase => ({
      strong: `${hello} ${name}\u202f!`,
      after: ` ${capitalized(dish)} ${moment[meal]}. ${other} a déjà mangé sa part.`,
    }),
  },

  /** § 4.3 : la ligne du repas du moment. */
  mealRow: {
    moment: (meal: Meal) => capitalized(moment[meal]),
    eaten: 'Mangé.',
    stamp: 'Mangé\u202f!',
    estimated: 'Estimé.',
    noted: 'Noté.',
    added: 'Ajouté.',
    nothingPlanned: 'Rien de prévu',
    /** Le mot de la semaine pour « pas là » (§ 4.4). */
    away: 'Je ne mange pas là',
    /** Les carrés qui remplacent la photo : un repas « autre chose », noté ou prévu, aux valeurs estimées ; un repas sans plat. */
    estimateMark: '≈',
    unknownMark: '?',
    eat: 'Mangé',
    dessert: '+ Dessert',
    /** Le lien de la petite ligne d'un plat prévu, et le bouton d'un repas sans rien de prévu : tous deux ouvrent « Qu'as-tu mangé ? ». */
    other: 'Autre chose\u202f?',
    note: 'Noter',
    /** Le bouton pendant l'envoi et pendant la vérification. */
    waiting: '…',
    /** § 5 : les trois cas d'échec, jamais confondus. */
    pending: 'En attente.',
    /** § 4.3 et § 5.2 : le texte visible reste « Annuler » ; le nom dit ce qu'il retire. */
    cancel: 'Annuler',
    cancelMeal: 'Annuler le repas',
    cancelDessert: 'Annuler le dessert',
    /** Les parts du frigo mangées en plus (« + Manger autre chose en plus ») ne sont pas un dessert (proposé). */
    cancelPortions: (count: number) => (single(count) ? 'Annuler la part en plus' : `Annuler les ${number.format(count)} parts en plus`),
    checking: 'Je vérifie…',
    unsure: 'Pas sûr que ce soit noté.',
    refused: 'Pas noté.',
    retry: 'Réessayer',
    verify: 'Vérifier',
  },

  /** § 5, § 5.1 et § 5.2 : ce que dit la bulle après « Mangé » et après « Annuler ». */
  eaten: {
    pending: waitingForNetwork,
    unsure: { strong: 'Pas sûr que ce soit noté.' } satisfies Phrase,
    unreachable: { strong: 'Pas sûr que ce soit noté.', after: ' Je n’arrive pas à joindre la cuisine.' } satisfies Phrase,
    refused: { strong: 'Oups, pas noté.', after: ' Réessaie.' } satisfies Phrase,
    mealChanged: { strong: 'Le repas a changé.', after: ' Regarde, et réessaie.' } satisfies Phrase,
    lastPortionTaken: (name: string): Phrase => ({ strong: `${name} vient de prendre la dernière part.` }),
    other: 'Autre chose\u202f?',
    close: 'Fermer',
    /**
     * § 10 de la spec Semaine : chaque part annulée retrouve le repas où elle était prévue, sauf si ce repas a pris autre chose
     * entre-temps (`taken`) ou si, sortie du congélateur, elle ne tient plus jusque-là (`expired`, ces repas dans `moments`,
     * « demain soir », chacun une fois) ; elle revient alors au frigo, jamais au congélateur (§ 6.1), et la bulle dit pourquoi.
     */
    cancelled: (taken: { parts: number; meals: readonly ChangedMeal[] }, expired: { parts: number; moments: readonly string[] }): Phrase => {
      const said: string[] = []
      if (taken.parts > 0)
        said.push(
          `${capitalized(list.format(taken.meals.map(changedMeal)))} ${single(taken.meals.length) ? 'a changé' : 'ont changé'} entre-temps\u202f: ${
            single(taken.parts) ? 'la part revient libre' : 'les parts reviennent libres'
          } au frigo.`,
        )
      if (expired.parts > 0)
        said.push(
          `${single(expired.parts) ? 'Je la remets' : 'Je les remets'} au frigo\u202f: une part sortie ne retourne pas au congélateur. ${
            single(expired.parts) ? 'Elle n’est plus prévue' : 'Elles ne sont plus prévues'
          } ${list.format(expired.moments)}.`,
        )
      return said.length === 0 ? undone : { ...undone, after: ` ${said.join(' ')}` }
    },
    /** § 4.2 : le refus d'une écriture qui n'est pas une note (« Oups, pas noté. » ne vaut que pour « Mangé »). */
    notCancelled: didNotWork,
    proteinLeft: (grams: number): Phrase => ({ strong: 'Bien joué\u202f!', after: ` Encore ${number.format(grams)} g de protéines et l’objectif tombe.` }),
    proteinReached: { strong: 'Bien joué\u202f!', after: ' Objectif protéines atteint.' } satisfies Phrase,
    energyOver: (kcal: number): Phrase => ({ strong: 'C’est noté.', after: ` ${number.format(kcal)} kcal de trop, rien de grave.` }),
    enjoy: (left?: { portions: number; dish: string }): Phrase => ({
      strong: 'Bon appétit\u202f!',
      after: left && ` Il reste ${counted(left.portions, 'part', 'parts')} ${ofDish(left.dish)}.`,
    }),
  },

  /**
   * § 4.2 : la chose à faire, son bouton et ce que la bulle dit après. Le moment d'une sortie (« demain midi », « jeudi soir ») est
   * écrit par l'écran à partir des jours de P1 ; une part à jeter se dit comme dans la bulle du Frigo.
   */
  chore: {
    takeOut: (count: number, dish: string, when: string): Phrase => ({ strong: '', after: `Sors ${portions(count)} ${ofDish(dish)} pour ${when}.` }),
    /** « ce soir », « demain midi », « jeudi soir », « jeudi 26 midi » */
    moment: (meal: Meal) => moment[meal],
    tomorrow: (meal: Meal) => `demain ${meal === 'lunch' ? 'midi' : 'soir'}`,
    weekday: (weekday: string, meal: Meal) => `${weekday} ${meal === 'lunch' ? 'midi' : 'soir'}`,
    /** `toDiscard` : les parts encore à jeter, que la tuile Frigo dit juste dessous ; tant qu'il en reste, le frigo n'est pas propre. */
    discarded: (toDiscard: number): Phrase => (toDiscard > 0 ? { strong: 'Merci\u202f!' } : { strong: 'Merci\u202f!', after: ' Frigo propre.' }),
    takenOut: (count: number, when: string): Phrase => ({
      strong: `${capitalized(portions(count))} ${single(count) ? 'sortie' : 'sorties'}\u202f!`,
      after: ` ${single(count) ? 'Prête' : 'Prêtes'} pour ${when}.`,
    }),
    discardButton: 'Jeté',
    takeOutButton: (count: number) => (single(count) ? 'Je la sors' : 'Je les sors'),
    /** Le texte visible reste « Annuler » ; le nom dit ce qu'il retire (§ 12). */
    undo: 'Annuler',
    undoDiscard: 'Annuler le jet',
    undoTakeOut: 'Annuler la sortie',
    waiting: '…',
    pending: waitingForNetwork,
    checking: { strong: 'Je vérifie…' } satisfies Phrase,
    unsure: { strong: 'Pas sûr que ce soit réglé.' } satisfies Phrase,
    unreachable: { strong: 'Pas sûr que ce soit réglé.', after: ' Je n’arrive pas à joindre la cuisine.' } satisfies Phrase,
    refused: didNotWork,
    /** Le « Jeté » ne s'annule plus : rien à réessayer. */
    tooLate: { strong: 'Oups, ça n’a pas marché.' } satisfies Phrase,
    undone,
    retry: 'Réessayer',
    verify: 'Vérifier',
    /** Une session à ranger depuis plus d'une heure (spec du monde Cuisiner, § 14). */
    toStore: (count: number): Phrase => ({
      strong: 'À ranger\u202f:',
      after: single(count) ? ' la barquette de la session.' : ` les ${number.format(count)} barquettes de la session.`,
    }),
    /** Proposé : une session en pause depuis plus de 24 heures (§ 14), avec la question de la cuisine passé ce délai (§ 11) ; « hier », « mardi », « mardi 3 ». */
    paused: (since: string): Phrase => ({ strong: 'En pause', after: ` depuis ${since}. On reprend, ou on arrête\u202f?` }),
    /** Les liens de ces deux choses, ceux de la bulle du monde Cuisiner. */
    store: 'Ranger',
    resume: 'Reprendre',
    /**
     * Plus aucun repas prévu ni session en cours : « On cuisine dimanche ? », « On cuisine aujourd'hui ? ». Popote au repos, le champ
     * est éteint : « ou dis-le-moi » inviterait à une chose impossible.
     */
    invitation: (when: string, resting: boolean): Phrase => ({
      strong: `On cuisine ${when}\u202f?`,
      after: resting ? ' Touche «\u202fCuisiner\u202f».' : ' Touche «\u202fCuisiner\u202f», ou dis-le-moi.',
    }),
    today: 'aujourd’hui',
  },

  /** § 4.4 et § 4.7 : la journée. Le chiffre visible est court (« 1 240 / 2 000 ») ; le nom de la jauge le dit en mots (§ 12). */
  journey: {
    energy: {
      name: 'Énergie',
      value: (value: number, goal: number) => `${number.format(value)} / ${number.format(goal)}`,
      label: (value: number, goal: number) => `Énergie\u202f: ${number.format(value)} sur ${number.format(goal)} kcal`,
    },
    protein: {
      name: 'Protéines',
      value: (value: number, goal: number) => `${number.format(value)} / ${number.format(goal)} g`,
      label: (value: number, goal: number) => `Protéines\u202f: ${number.format(value)} sur ${number.format(goal)} g`,
      /** Sous la jauge d'un jour (spec « Semaine et frigo », § 7) : ce qui manque pour atteindre l'objectif. */
      left: (grams: number) => `encore ${number.format(grams)} g`,
    },
    noGoals: { strong: 'Tes objectifs\u202f?', after: ' Je doserai tes parts pour toi.' } satisfies Phrase,
    setGoals: 'Régler',
  },

  /** § 4.5 : les quatre tuiles, leur nom et leur phrase d'état ; le nom du lien les reprend tous deux, séparés pour un lecteur d'écran (§ 12). */
  worlds: {
    separator: '\u202f: ',
    week: {
      name: 'Semaine',
      /** Proposé : la spec ne dit que « Demain » et le jour ; le jour même, son nom (« Lundi » un lundi) se lirait lundi prochain. */
      sameDay: (meal: Meal) => capitalized(moment[meal]),
      tomorrow: 'Demain',
      weekday: capitalized,
      upcoming: (when: string, first: string, second: string | undefined) =>
        second === undefined ? `${when}\u202f: ${inSentence(first)}` : `${when}\u202f: ${inSentence(first)}, puis ${inSentence(second)}`,
      nothingPlanned: 'Rien de prévu',
      /** Proposé : le mot de la carte de la semaine (« pas là »). */
      away: 'pas là',
    },
    fridge: {
      name: 'Frigo',
      portions: (portions: number) => counted(portions, 'part', 'parts'),
      ofDish: (portions: number, dish: string) => `${counted(portions, 'part', 'parts')} ${ofDish(dish)}`,
      dishes: (portions: number, dishes: number) => `${counted(portions, 'part', 'parts')}, ${counted(dishes, 'plat', 'plats')}`,
      toTakeOut: (stock: string, count: number) => `${stock}, ${number.format(count)} à sortir`,
      toDiscard: (stock: string, count: number) => `${stock}, ${number.format(count)} à jeter`,
      empty: 'Vide',
    },
    budget: { name: 'Budget' },
    /** Les huit états de la session (spec du monde Cuisiner, § 14) : le serveur choisit le premier, dans l'ordre de la bulle. */
    kitchen: {
      name: 'Cuisiner',
      ringing: 'Dring\u202f!',
      cooking: (done: number, total: number) => `En cuisine\u202f: ${number.format(done)} / ${number.format(total)}`,
      toStore: (count: number) => `${counted(count, 'barquette', 'barquettes')} à ranger`,
      paused: 'En pause',
      ready: 'Tout est là',
      shopping: (count: number) => `${counted(count, 'article', 'articles')} à prendre`,
      menu: (servings: number, target: number) => `Menu\u202f: ${number.format(servings)} / ${counted(target, 'part', 'parts')}`,
      newSession: 'Nouvelle session',
      /** Mise en avant, plus aucun repas prévu (§ 4.5). */
      suggest: (weekday: string) => `On cuisine ${weekday}\u202f?`,
    },
  },

  talkBar: {
    /** § 4.6 : le texte de la barre, qui la nomme aussi (le nom accessible contient ce qu'on lit). */
    prompt: 'Parle-moi, ou écris',
    /** Le micro de la barre : le nom du micro du prototype. Il ouvre le mode vocal. */
    microphone: 'Parler',
  },
  /** § 7 : le mode vocal, plein écran, ouvert par le micro de la barre. */
  voice: {
    /** La pastille, qui nomme aussi l'écran. */
    name: 'Mode vocal',
    close: 'Fermer',
    /** Le gros micro rouge : il coupe ou reprend l'écoute. */
    microphone: 'Écouter',
    listening: 'Je t’écoute…',
    noting: 'Je note…',
    /** Le serveur dort : le mode vocal le dit lui-même, l'écran de réveil ne le recouvre pas. */
    waking: 'Je me réveille…',
    answering: 'Je te réponds',
    paused: 'Touche le micro pour reprendre.',
    refused: { strong: 'Je n’ai pas accès au micro.', after: ' Écris-moi, ou autorise le micro dans les réglages de ton téléphone.' } satisfies Phrase,
    /** La dictée coupée côté serveur (`dictee_indisponible`) : la phrase de l'API. */
    unheard: { strong: 'Écris-moi, je ne t’entends pas pour le moment.' } satisfies Phrase,
    /** Ferme le mode vocal et ouvre la feuille de Popote. */
    write: 'Écrire',
    /** Dit à la place d'une réponse qui contient un montant d'argent : il s'affiche, il ne se dit jamais. */
    shown: 'Je te l’affiche.',
    /** Les boutons du récapitulatif dans le mode vocal. */
    validate: 'Valider',
    correct: 'Corriger',
    noted: 'C’est noté\u202f!',
    /** Après « C'est noté ! », dit et écrit : « Tu es à **1 980 kcal** et **111 g** de protéines. » */
    day: (kcal: number, protein: number): { t: 'txt' | 'gras'; v: string }[] => [
      { t: 'txt', v: 'Tu es à ' },
      { t: 'gras', v: `${number.format(Math.round(kcal))} kcal` },
      { t: 'txt', v: ' et ' },
      { t: 'gras', v: `${number.format(Math.round(protein))} g` },
      { t: 'txt', v: ' de protéines.' },
    ],
  },
  /** § 6 et § 8 : la feuille de Popote, ouverte par la barre. */
  popote: {
    title: 'Dis-moi',
    line: 'Je réponds, et je fais.',
    /** § 9 : sur PC, Popote toujours ouverte dans sa colonne ; `name` nomme la région, que son titre change ou non. */
    column: { name: 'Popote', title: 'Parle-moi' },
    shortcuts: ['Ce soir, on mange quoi\u202f?', 'Lance une session', 'Reste quoi au congélateur\u202f?', 'Le budget\u202f?'],
    /** Le nom du champ, celui du prototype ; « Écris, ou parle » en est l'indication. */
    request: 'Ta demande',
    placeholder: 'Écris, ou parle',
    close: 'Fermer',
    failed: { strong: 'Je n’ai pas réussi à répondre.', after: ' Réessaie.' } satisfies Phrase,
    retry: 'Réessayer',
    /** § 6 : le bouton qui emmène vers l'écran que la réponse nomme ; il ne reprend pas son nom, celui d'un raccourci. */
    go: 'M’y emmener',
    /** Sous la réponse d'un tour : quatre causes, et la phrase gardée seulement si la personne le dit (plan IA, I14c). */
    notThat: {
      open: 'Ce n’est pas ça',
      title: 'Ce n’est pas ça',
      cause: 'Qu’est-ce qui ne va pas\u202f?',
      causes: { mauvais_chiffre: 'Mauvais chiffre', mauvais_ecran: 'Mauvais écran', pas_ce_que_j_ai_dit: 'Pas ce que j’ai dit', autre: 'Autre' },
      chooseCause: 'Choisis ce qui ne va pas.',
      keep: 'Je garde cette phrase pour apprendre\u202f?',
      no: 'Non',
      yes: 'Oui',
      /** Ce que la page de confidentialité dit de la phrase gardée (`legal.ts`) : les deux doivent rester d'accord. */
      keepHelp: 'Ta phrase et ma réponse, sans les prénoms du foyer\u202f: 30 jours dans l’appli, puis dans mes essais privés, jusqu’à ce que tu retires ton accord.',
      send: 'Envoyer',
      lost: 'Je ne retrouve plus cette réponse.',
      thanks: 'Merci de me l’avoir dit.',
    },
    resting: {
      title: 'Je me repose',
      /** `time` : « 6 h », « 6 h 30 », l'heure de retour rendue par l'API ; `tomorrow` : demain, sinon aujourd'hui (jours de Paris). */
      back: (time: string, tomorrow: boolean) => `De retour ${tomorrow ? 'demain ' : ''}à ${time}.`,
      tomorrow: { before: 'J’ai beaucoup parlé aujourd’hui\u202f: je ne réponds plus jusqu’à demain matin. ', strong: 'Tout le reste de l’appli marche.' } satisfies Phrase,
      /** Un retour qui n'est pas demain (dans la journée, la limite du mois, l'assistant coupé) : la spec n'en dit que ce qui reste vrai. */
      later: { strong: 'Tout le reste de l’appli marche.' } satisfies Phrase,
      /** L'annonce de la marmite endormie, à la place de celle du réveil. */
      announce: (time: string, tomorrow: boolean) => `Popote se repose jusqu’à ${tomorrow ? 'demain' : time}.`,
    },
    /** § 5.6, § 5.7 et § 6 : le récapitulatif à lignes, ses marques, sa validation. */
    recap: {
      heading: (meal: Meal): Phrase => ({ strong: `Ton ${meal === 'lunch' ? 'déjeuner' : 'dîner'}`, after: ', si j’ai bien compris\u202f:' }),
      missing: (count: number): Phrase => ({ strong: 'Voilà ce que j’ai compris.', after: ` Il me manque ${MISSING[count] ?? `${number.format(count)} choses`}.` }),
      /** Le nom de chaque marque pour un lecteur d'écran : à l'œil, ✓ ou ?. */
      marks: { compris: 'Compris', estime: 'Estimé', a_preciser: 'À préciser' },
      estimated: 'estimé',
      alreadyNoted: 'déjà noté',
      quantity: (value: number, unit: 'g' | 'piece' | 'portion') => (unit === 'g' ? `${tenth.format(value)} g` : counted(value, UNITS[unit][0], UNITS[unit][1])),
      unit: (unit: 'g' | 'piece' | 'portion') => (unit === 'g' ? 'g' : UNITS[unit][1]),
      /** Les valeurs d'une ligne (« environ 160 kcal, 2 g prot. ») ; `null` si elle n'en a pas encore. */
      values: (kcal: number | null, protein: number | null, estimated: boolean) => {
        const known = nutrients(kcal, protein)
        return known === '' ? null : `${estimated ? 'environ ' : ''}${known}`
      },
      total: (kcal: number, protein: number) => `En tout\u202f: + ${tenth.format(kcal)} kcal, + ${tenth.format(protein)} g prot.`,
      validate: 'Tout valider',
      modify: 'Modifier',
      edit: {
        quantity: (label: string) => `Quantité de ${label}`,
        kcal: (label: string) => `Calories de ${label}`,
        protein: (label: string) => `Protéines de ${label}, en g`,
        remove: (label: string) => `Retirer ${label}`,
        save: 'Enregistrer',
        keep: 'Ne rien changer',
      },
      /** Un refus du serveur : rien n'est écrit, le bloc à jour est montré. */
      refused: {
        changed: { strong: 'Il a changé.', after: ' Regarde, et valide de nouveau.' } satisfies Phrase,
        done: { strong: 'C’est déjà fait.' } satisfies Phrase,
        gone: { strong: 'Il n’est plus valable.', after: ' Redis-le-moi.' } satisfies Phrase,
      },
      failed: didNotWork,
      unreadable: { strong: 'Je n’arrive pas à le montrer.', after: ' Redis-le-moi.' } satisfies Phrase,
      /** § 5.4, § 5.6 et § 8 : l'étiquette d'un produit, lue sur une photo, remplace une estimation ou donne les valeurs qui manquent. */
      label: {
        take: 'Photo de l’étiquette',
        say: 'Les dire',
        retake: 'Reprendre la photo',
        reading: 'Je lis l’étiquette…',
        /** La colonne lue : « aux 100 g », « par pot », « par portion » (sans unité imprimée). */
        per: (basis: 'per_100g' | 'per_portion', unit: string | null) => (basis === 'per_100g' ? 'aux 100 g' : `par ${unit ?? 'portion'}`),
        /**
         * « **80 kcal, 8 g prot. par pot**, lu sur l'étiquette. » La spec dit « le pot » : le genre d'une unité lue sur l'emballage ne
         * se devine pas, la phrase prend celle des habitudes (« 8 g prot. par pot »). Une valeur illisible n'y est pas.
         */
        read: (kcal: number | null, protein: number | null, per: string): Phrase => ({
          strong: `${nutrients(kcal, protein)} ${per}`,
          after: ', lu sur l’étiquette.',
        }),
        kcal: (food: string, per: string) => `Calories ${per} ${of(food)}`,
        protein: (food: string, per: string) => `Protéines ${per} ${of(food)}, en g`,
        portion: (food: string, per: string) => `Grammes ${per} ${of(food)}`,
        /** Au frigo (spec Semaine et Frigo § 11.3), le produit n'a pas encore de nom : la personne garde ou corrige celui qui est lu. */
        name: 'Nom du produit',
        nameMissing: 'Écris son nom.',
        thisProduct: 'ce produit',
        save: 'Enregistrer',
        unreadable: { strong: 'Je n’arrive pas à lire cette étiquette.' } satisfies Phrase,
        tooMany: { strong: 'Trois photos au plus', after: '\u202f: le devant et le dos du même produit.' } satisfies Phrase,
        /** `wait` vient de `dureeLisible` (« 1 minute »). */
        tooFast: (wait: string): Phrase => ({ strong: 'Trop de demandes.', after: ` Réessaie dans ${wait}.` }),
        resting: { strong: 'Je me repose.', after: ' Dis-moi ses valeurs.' } satisfies Phrase,
        implausible: { strong: 'Ces valeurs ne tiennent pas.', after: ' Vérifie-les.' } satisfies Phrase,
        failed: didNotWork,
      },
    },
    /** Un fait que Popote propose de retenir : la bulle le dit (« Je peux retenir : **Aime : Courgette** (pour toi). »). Proposés. */
    fact: {
      validate: 'Valider',
      refuse: 'Non',
    },
    /** Un réglage que Popote propose (spec Foyer § 9.4) : ce qu'il change vient du serveur. */
    setting: {
      validate: 'Valider',
      modify: 'Modifier',
    },
    /** Les charges dites dans la barre (spec Budget § 5.2), posées ensemble par « Tout valider » (`recap.validate`). */
    charges: {
      // Proposée : la spec ne dit pas l'en-tête du bloc.
      heading: { strong: 'Voilà ce que j’ai compris.', after: ' Je les note\u202f?' } satisfies Phrase,
      /** « Copropriété, 240 € par trimestre, la prochaine en mars, à deux ». */
      line: (label: string, amount: string, per: string, dueMonth: string | null, whose: string) =>
        `${label}, ${amount} ${per}${dueMonth === null ? '' : `, la prochaine en ${dueMonth}`}, ${whose}`,
      /** Le Budget refuse une ligne : aucune n'est posée. Proposées, comme le refus d'une pastille sur l'écran. */
      refused: {
        // « La charge » porte l'accord : le nom dit (« Loyer », « Électricité ») n'a pas de genre connu.
        exists: (label: string): Phrase => ({ strong: `La charge «\u202f${label}\u202f» est déjà dite,`, after: ' à un autre montant\u202f: rien n’est noté.' }),
        /** Mène à la mise en place du budget, où la charge déjà dite se corrige. */
        correct: 'La corriger dans le budget',
        posed: { strong: 'Le budget est déjà posé.', after: ' Ses charges se changent dans le Budget.' } satisfies Phrase,
        other: (label: string): Phrase => ({ strong: `${label} ne passe pas.`, after: ' Rien n’est noté.' }),
      },
    },
  },
  /** § 5.3 : « + Dessert », une habitude dosée au reste du jour. */
  dessert: {
    offer: {
      /** `protein` : ce qui manque, ou `null` quand l'objectif est atteint (la fin de la phrase tombe). */
      left: (kcal: number, protein: number | null): Phrase => ({
        strong: 'Un dessert\u202f?',
        after: protein === null ? ` Il te reste ${number.format(kcal)} kcal.` : ` Il te reste ${number.format(kcal)} kcal et ${number.format(protein)} g de protéines.`,
      }),
      reached: { strong: 'Un dessert\u202f?', after: ' Tu es déjà à ton objectif d’énergie.' } satisfies Phrase,
      noGoals: { strong: 'Un dessert\u202f?' } satisfies Phrase,
    },
    title: 'Quoi d’autre\u202f?',
    line: 'Une habitude, ou dis-le-moi.',
    /**
     * Proposé, la spec n'en donne qu'un exemple : « **2 pots** de fromage blanc comme d'habitude, et **30 g** de granola au lieu de
     * 40 : tu tombes juste. » `usual` : la quantité habituelle d'une ligne qui baisse.
     */
    proposal: (lines: { quantity: string; name: string; usual: number | null }[]): { t: 'gras' | 'txt'; v: string }[] => [
      ...lines.flatMap(({ quantity, name, usual }, index) => [
        ...(index === 0 ? [] : [{ t: 'txt' as const, v: index === lines.length - 1 ? ', et ' : ', ' }]),
        { t: 'gras' as const, v: quantity },
        { t: 'txt' as const, v: ` ${of(name)} ${usual === null ? 'comme d’habitude' : `au lieu de ${number.format(usual)}`}` },
      ]),
      { t: 'txt', v: '\u202f: tu tombes juste.' },
    ],
    /** La valeur de référence d'une ligne : « 8 g prot. par pot », « 10 g prot. aux 100 g ». */
    reference: (protein: number, unit: string) => `${tenth.format(protein)} g prot. ${unit === 'g' ? 'aux 100 g' : `par ${unit}`}`,
    /** « 30 g », « 1 pot », « 2 pots » */
    quantity: (value: number, unit: string) => (unit === 'g' ? `${number.format(value)} g` : counted(value, unit, pluralOf(unit))),
    less: (name: string) => `Moins ${of(name)}`,
    more: (name: string) => `Plus ${of(name)}`,
    lessMark: '−',
    moreMark: '+',
    totals: 'Totaux du dessert',
    total: (kcal: number, protein: number) => `Ce dessert\u202f: + ${number.format(kcal)} kcal, + ${tenth.format(protein)} g prot.`,
    day: (value: number, goal: number) => `Ta journée\u202f: ${number.format(value)} / ${number.format(goal)} kcal`,
    add: (meal: Meal) => `Ajouter ${meal === 'lunch' ? 'au déjeuner' : 'au dîner'}`,
    other: 'Autre dessert',
    /** Proposé : un aliment de l'habitude a été retiré ou a changé (`habitude_obsolete`). */
    obsolete: { strong: 'Cette habitude a changé.', after: ' Choisis-en une autre, ou dis-le-moi.' } satisfies Phrase,
    failed: didNotWork,
    /** La bulle, le dessert noté : « Pile 2 000 ! » quand l'énergie tombe exactement sur l'objectif. */
    exact: (goal: number, meal: Meal): Phrase => ({ strong: `Pile ${number.format(goal)}\u202f!`, after: ` Dessert noté avec ton ${meal === 'lunch' ? 'déjeuner' : 'dîner'}.` }),
    noted: { strong: 'Noté.' } satisfies Phrase,
  },
  /** § 5.5 : la feuille « Qu'as-tu mangé ? », un autre plat du frigo noté à la place du plat prévu. */
  other: {
    title: 'Qu’as-tu mangé\u202f?',
    line: 'Un plat du frigo, ou dis-le-moi.',
    /** Le nom court d'un plat sur son raccourci et dans la bulle de la personne : « Chili ». */
    dish: capitalized,
    /**
     * Proposé, sur le modèle de l'estimation (« **Kebab-frites :** environ 950 kcal… ») : les valeurs de la part, « environ » quand elles
     * sont estimées (§ 5.4) ; sans valeurs (`null`), Popote dit ce qu'elle ne sait pas plutôt que 0 kcal. `missing` dit avant la note le
     * repas prévu que la part quitte (« Il en manquera une à Léa dimanche soir. », cas 58 du monde Semaine).
     */
    recap: (dish: string, values: { kcal: number; protein: number; estimated: boolean } | null, meal: Meal, missing: string | null): Phrase => ({
      strong: `${capitalized(dish)}\u202f:`,
      after: `${
        values === null
          ? ' je ne connais pas ses valeurs.'
          : ` ${values.estimated ? 'environ ' : ''}${number.format(values.kcal)} kcal et ${number.format(values.protein)} g de protéines.`
      }${missing === null ? '' : ` ${missing}`} Je le note pour ${moment[meal]}\u202f?`,
    }),
    estimated: 'estimé',
    note: 'Noter',
    correct: 'Corriger',
    failed: didNotWork,
    /**
     * « **C'est noté.** 190 kcal de trop, rien de grave. » La part prévue ne se dit pas : elle attend sa réponse, et la bulle demande
     * ensuite « Et ta part de lasagnes ? » (critère 65 du monde Semaine et frigo).
     */
    noted: (over: number | null): Phrase => ({
      strong: 'C’est noté.',
      after: over === null ? '' : ` ${number.format(over)} kcal de trop, rien de grave.`,
    }),
  },
  /** La feuille d'attente de ce qui n'existe pas encore (le rattrapage de la semaine y renvoie la voix). */
  soon: {
    title: 'Bientôt',
    listening: 'Popote apprend à t’écouter\u202f: ce sera là très vite.',
    close: 'Fermer',
  },
} as const
