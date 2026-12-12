import type { Phrase } from './budget'

// Textes du parcours « Aujourd'hui » (spec `2026-11-13-parcours-aujourdhui-design.md`), au mot près. Les noms des plats et les
// prénoms viennent de l'API (P1) : ce catalogue ne calcule ni le jour ni le moment.
type Meal = 'lunch' | 'dinner'

const moment = { lunch: 'ce midi', dinner: 'ce soir' } as const satisfies Record<Meal, string>
const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1)
const plurals = new Intl.PluralRules('fr')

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

  /** § 4.3 : la ligne du repas du moment, en lecture. */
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
  },

  talkBar: {
    /** § 4.6 : le texte de la barre, qui la nomme aussi (le nom accessible contient ce qu'on lit). */
    prompt: 'Parle-moi, ou écris',
    /** Le micro de la barre : le nom du micro du prototype. */
    microphone: 'Parler',
  },
  /** La feuille d'attente que la barre et le micro ouvrent tant que la feuille de Popote et le mode vocal n'existent pas (plan, H1). */
  soon: {
    title: 'Bientôt',
    text: 'Popote apprend à t’écouter : ce sera là très vite.',
    close: 'Fermer',
  },
} as const
