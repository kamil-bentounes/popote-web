import type { Phrase } from './budget'

// Textes du parcours « Aujourd'hui » (spec `2026-11-13-parcours-aujourdhui-design.md`), au mot près. Les noms des plats et les
// prénoms viennent de l'API (P1) : ce catalogue ne calcule ni le jour ni le moment.
type Meal = 'lunch' | 'dinner'

const moment = { lunch: 'ce midi', dinner: 'ce soir' } as const satisfies Record<Meal, string>
const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1)
const plurals = new Intl.PluralRules('fr')
const number = new Intl.NumberFormat('fr-FR')
/** « 1 part », « 1 200 parts » */
const counted = (count: number, one: string, many: string) => `${number.format(count)} ${plurals.select(count) === 'one' ? one : many}`

export const today = {
  /** § 12 : le titre de l'écran, masqué à l'œil. */
  heading: 'Aujourd’hui',
  /** § 4.1 : « 1 jour », « 7 jours » ; la série ne se lit pas seule, d'où son nom pour un lecteur d'écran. */
  streak: {
    label: 'Série : ',
    days: (days: number) => `${days} ${plurals.select(days) === 'one' ? 'jour' : 'jours'}`,
  },
  account: 'Mon compte',

  /** § 4.2 : la salutation ; « Bonjour » de 5 h à 18 h, « Bonsoir » ensuite, au moment que dit l'API. */
  greeting: {
    hello: { daytime: 'Bonjour', evening: 'Bonsoir' },
    planned: (hello: string, name: string, meal: Meal, dish: string): Phrase => ({ strong: `${hello} ${name} !`, after: ` ${capitalized(moment[meal])}, c’est ${dish}.` }),
    nothingPlanned: (hello: string, name: string, meal: Meal): Phrase => ({ strong: `${hello} ${name} !`, after: ` Rien au menu ${moment[meal]}.` }),
    otherAte: (hello: string, name: string, meal: Meal, dish: string, other: string): Phrase => ({
      strong: `${hello} ${name} !`,
      after: ` ${capitalized(dish)} ${moment[meal]}. ${other} a déjà mangé sa part.`,
    }),
  },

  /** § 4.3 : la ligne du repas du moment. */
  mealRow: {
    moment: (meal: Meal) => capitalized(moment[meal]),
    eaten: 'Mangé.',
    stamp: 'Mangé !',
    estimated: 'Estimé.',
    noted: 'Noté.',
    added: 'Ajouté.',
    nothingPlanned: 'Rien de prévu',
    /** Les carrés qui remplacent la photo : un repas noté « autre chose », un repas sans rien de prévu. */
    estimateMark: '≈',
    unknownMark: '?',
    eat: 'Mangé',
    dessert: '+ Dessert',
    /** Le bouton pendant l'envoi et pendant la vérification. */
    waiting: '…',
    /** § 5 : les trois cas d'échec, jamais confondus. */
    pending: 'En attente.',
    /** § 4.3 et § 5.2 : le texte visible reste « Annuler » ; le nom dit ce qu'il retire. */
    cancel: 'Annuler',
    cancelMeal: 'Annuler le repas',
    cancelDessert: 'Annuler le dessert',
    checking: 'Je vérifie…',
    unsure: 'Pas sûr que ce soit noté.',
    refused: 'Pas noté.',
    retry: 'Réessayer',
    verify: 'Vérifier',
  },

  /** § 5, § 5.1 et § 5.2 : ce que dit la bulle après « Mangé » et après « Annuler ». */
  eaten: {
    pending: { strong: 'Part dès que le réseau revient.', after: ' Je le garde d’ici là.' } satisfies Phrase,
    unsure: { strong: 'Pas sûr que ce soit noté.' } satisfies Phrase,
    unreachable: { strong: 'Pas sûr que ce soit noté.', after: ' Je n’arrive pas à joindre la cuisine.' } satisfies Phrase,
    refused: { strong: 'Oups, pas noté.', after: ' Réessaie.' } satisfies Phrase,
    mealChanged: { strong: 'Le repas a changé.', after: ' Regarde, et réessaie.' } satisfies Phrase,
    lastPortionTaken: (name: string): Phrase => ({ strong: `${name} vient de prendre la dernière part.` }),
    other: 'Autre chose ?',
    close: 'Fermer',
    cancelled: { strong: 'C’est annulé.' } satisfies Phrase,
    /** § 4.2 : le refus d'une écriture qui n'est pas une note (« Oups, pas noté. » ne vaut que pour « Mangé »). */
    notCancelled: { strong: 'Oups, ça n’a pas marché.', after: ' Réessaie.' } satisfies Phrase,
    proteinLeft: (grams: number): Phrase => ({ strong: 'Bien joué !', after: ` Encore ${number.format(grams)} g de protéines et l’objectif tombe.` }),
    proteinReached: { strong: 'Bien joué !', after: ' Objectif protéines atteint.' } satisfies Phrase,
    energyOver: (kcal: number): Phrase => ({ strong: 'C’est noté.', after: ` ${number.format(kcal)} kcal de trop, rien de grave.` }),
    enjoy: (left?: { portions: number; dish: string }): Phrase => ({
      strong: 'Bon appétit !',
      after: left && ` Il reste ${counted(left.portions, 'part', 'parts')} de ${left.dish}.`,
    }),
  },

  /** § 4.4 et § 4.7 : la journée. Le chiffre visible est court (« 1 240 / 2 000 ») ; le nom de la jauge le dit en mots (§ 12). */
  journey: {
    energy: {
      name: 'Énergie',
      value: (value: number, goal: number) => `${number.format(value)} / ${number.format(goal)}`,
      label: (value: number, goal: number) => `Énergie : ${number.format(value)} sur ${number.format(goal)} kcal`,
    },
    protein: {
      name: 'Protéines',
      value: (value: number, goal: number) => `${number.format(value)} / ${number.format(goal)} g`,
      label: (value: number, goal: number) => `Protéines : ${number.format(value)} sur ${number.format(goal)} g`,
    },
    noGoals: { strong: 'Tes objectifs ?', after: ' Je doserai tes parts pour toi.' } satisfies Phrase,
    setGoals: 'Régler',
  },

  /** § 4.5 : les quatre tuiles, leur nom et leur phrase d'état ; le nom du lien les reprend tous deux, séparés pour un lecteur d'écran (§ 12). */
  worlds: {
    separator: ' : ',
    week: {
      name: 'Semaine',
      tomorrow: 'Demain',
      weekday: capitalized,
      upcoming: (when: string, first: string, second: string | undefined) => (second === undefined ? `${when} : ${first}` : `${when} : ${first}, puis ${second}`),
      nothingPlanned: 'Rien de prévu',
    },
    fridge: {
      name: 'Frigo',
      portions: (portions: number) => counted(portions, 'part', 'parts'),
      ofDish: (portions: number, dish: string) => `${counted(portions, 'part', 'parts')} de ${dish}`,
      dishes: (portions: number, dishes: number) => `${counted(portions, 'part', 'parts')}, ${counted(dishes, 'plat', 'plats')}`,
      toTakeOut: (stock: string, count: number) => `${stock}, ${number.format(count)} à sortir`,
      toDiscard: (stock: string, count: number) => `${stock}, ${number.format(count)} à jeter`,
      empty: 'Vide',
    },
    budget: { name: 'Budget' },
    kitchen: {
      name: 'Cuisiner',
      newSession: 'Nouvelle session',
      suggest: (weekday: string) => `On cuisine ${weekday}\u202f?`,
      inProgress: 'Session en cours',
    },
  },

  talkBar: {
    /** § 4.6 : le texte de la barre, qui la nomme aussi (le nom accessible contient ce qu'on lit). */
    prompt: 'Parle-moi, ou écris',
    /** Le micro de la barre : le nom du micro du prototype. */
    microphone: 'Parler',
  },
  /**
   * La feuille d'attente de ce qui n'existe pas encore : la barre et le micro l'ouvrent tant que la feuille de Popote et le mode
   * vocal n'existent pas (plan, H1), « + Dessert » et « Autre chose ? » tant que le dessert et la feuille « Qu'as-tu mangé ? »
   * n'existent pas (H6).
   */
  soon: {
    title: 'Bientôt',
    listening: 'Popote apprend à t’écouter : ce sera là très vite.',
    close: 'Fermer',
  },
} as const
