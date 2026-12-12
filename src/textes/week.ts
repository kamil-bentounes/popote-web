// Les phrases de l'écran Semaine (spec du monde Semaine et Frigo, § 4.4, § 5 et § 16), au mot près. Les jours arrivent déjà écrits
// (`src/week/days.ts`) : ce catalogue ne compte aucune date. Les phrases marquées « proposé » manquent à la spec (question posée).
import type { Phrase } from './budget'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'
const list = new Intl.ListFormat('fr', { type: 'conjunction' })

type Meal = 'lunch' | 'dinner'
const MEAL = { lunch: 'midi', dinner: 'soir' } as const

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

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** « de gratin », « d’omelette » : l'élision devant une voyelle ; jamais devant un « h », souvent aspiré (« de hachis »). */
export const of = (name: string) => (/^[aeiouyàâäéèêëîïôöùûüœ]/i.test(name) ? `d’${name}` : `de ${name}`)

export const week = {
  heading: 'Semaine',
  backToHome: 'Retour à l’accueil',
  /** Proposé, sur le modèle de « Je lis le budget… ». */
  loading: 'Je lis la semaine…',
  onlyMe: 'Moi seulement',
  seeFridge: 'Voir le frigo',
  /** Proposé : la spec dit « Glisser vers la droite montre les sept jours d'avant ». */
  daysBefore: 'Les sept jours d’avant',
  /** Le nom du bandeau et de la liste, pour un lecteur d'écran (proposé). */
  strip: 'Les jours',
  days: 'Les repas',
  today: 'Aujourd’hui',
  tomorrow: 'Demain',
  dayMarked: 'je ne note pas ce jour',
  meals: { lunch: 'Midi', dinner: 'Soir' },
  dayWord,
  moment,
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
  notNotedDish: (name: string) => `pas noté : ${name}`,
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
  dot: (meal: Meal, state: 'empty' | 'planned' | 'noted') => `${MEAL[meal]} : ${{ empty: 'rien de prévu', planned: 'prévu', noted: 'noté' }[state]}`,
  /** Ce qu'un lecteur d'écran lit d'un repas (§ 16) : « mercredi 18, soir : curry, pour Sam et Léa, à sortir mardi soir ». */
  mealSentence: (day: string, meal: Meal, parts: readonly string[]) => `${day}, ${MEAL[meal]} : ${parts.join(', ')}`,

  bubble: {
    /** Le prénom manque quand celui qui a mangé la part a quitté le foyer (proposé, comme « L’autre » du budget). */
    someone: 'L’autre',
    /** `when` manque quand l'API ne dit aucun repas perdu : la phrase s'arrête au plat. */
    partTaken: (taker: string, count: number, dish: string | null, when: string | null): Phrase =>
      count <= 1
        ? { strong: `${taker} a mangé ta part${dish === null ? '' : ` ${of(dish)}`}.`, after: when === null ? '' : ` Ton repas de ${when} est à remplir.` }
        : { strong: `${taker} a mangé ${count} parts prévues pour toi.` },
    /** « votre semaine » à deux, « ta semaine » seul (proposé). */
    freshPortions: (count: number, alone: boolean): Phrase => {
      const yours = alone ? 'ta semaine' : 'votre semaine'
      return isOne(count)
        ? { strong: 'Une part toute fraîche !', after: ` Je la place dans ${yours} ?` }
        : { strong: `${count} parts toutes fraîches !`, after: ` Je les place dans ${yours} ?` }
    },
    unplacedPortions: (count: number, dish: string, before: string): Phrase =>
      isOne(count)
        ? { strong: `Une part ${of(dish)}`, after: ` n’est prévue nulle part avant ${before}.` }
        : { strong: `${count} parts ${of(dish)}`, after: ` ne sont prévues nulle part avant ${before}.` },
    /** « Hier, 2 repas pas notés. » ; sur plusieurs jours, « Depuis lundi, 4 repas pas notés. » (proposé). */
    uncaughtMeals: (count: number, oldest: string, sameDay: boolean): Phrase => ({
      strong: `${sameDay ? capitalized(oldest) : `Depuis ${oldest}`}, ${count} ${isOne(count) ? 'repas pas noté' : 'repas pas notés'}.`,
      after: isOne(count) ? ' On le rattrape ?' : ' On les rattrape ?',
    }),
    /** « Ce soir : lasagnes. » */
    next: (when: string, dish: string) => `${capitalized(when)} : ${dish}.`,
    /** « Et demain midi, tu manges où ? » après le prochain repas prévu ; « Demain midi, tu manges où ? » seule (proposé). */
    emptyMeal: (when: string, afterNext: boolean) => (afterNext ? `Et ${when}, tu manges où ?` : `${capitalized(when)}, tu manges où ?`),
    coveredUntil: (when: string) => `C’est prévu jusqu’à ${when}.`,
    /** Rien à faire et rien de prévu : qui ne remplit aucun repas (proposé). */
    nothingToDo: 'Rien à faire pour l’instant.',
  },
} as const
