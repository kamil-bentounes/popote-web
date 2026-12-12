// Les phrases du frigo (spec du monde Semaine et Frigo, § 4.3 et § 8), au mot près. Les jours arrivent déjà écrits
// (`src/week/days.ts`) : ce catalogue ne compte aucune date. Les phrases marquées « proposé » manquent à la spec (question posée).
import type { Phrase } from './budget'
import { of } from './week'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'
const parts = (count: number) => `${count} ${isOne(count) ? 'part' : 'parts'}`
/** « Une part », « 2 parts » : en tête d'une phrase de la bulle, une part s'écrit en lettres. */
const partsInWords = (count: number) => (count === 1 ? 'Une part' : `${count} parts`)
const days = (count: number) => `${count} ${isOne(count) ? 'jour' : 'jours'}`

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
  doorSays: (word: string) => `Sur la porte : ${word}`,
  seeWeek: 'Voir la semaine',
  toCheck: 'à vérifier',

  door: {
    empty: 'Vide',
    portions: parts,
    singleDish: (count: number, dish: string) => `${parts(count)} ${of(dish)}`,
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
    cooked: (day: string) => `Cuisinées ${day}`,
    bought: (date: string) => `Achetées le ${date}`,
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
    state: { freezer: 'au congélateur', taken_out: 'sortie', to_discard: 'à jeter' },
    planned: (meal: string) => `prévue ${meal}`,
    gone: 'Ce plat n’est plus là.',
    unread: 'Je n’ai pas pu lire ce plat.',
    retry: 'Réessayer',
  },

  /** Le repas d'une question, toujours avec le nom du jour : « mercredi soir », même pour hier (§ 4.4, règle 3). */
  mealOn: (weekday: string, meal: 'lunch' | 'dinner') => `${weekday} ${meal === 'lunch' ? 'midi' : 'soir'}`,

  /** La bulle (§ 8) : les textes de l'accueil, repris au mot près. */
  bubble: {
    discard: (count: number, dish: string, since: string, thawed: boolean): Phrase => ({
      strong: `${partsInWords(count)} ${of(dish)}`,
      after: ` ${thawed ? 'décongelée' : 'périmée'}${isOne(count) ? '' : 's'} depuis le ${since} : à jeter.`,
    }),
    /** La seconde phrase et le pluriel sont proposés : la question seule ne dit pas de quelle part on parle. */
    askEaten: (count: number, dish: string, when: string): Phrase =>
      isOne(count)
        ? { strong: `Tu l’as mangée ${when} ?`, after: ` Ta part ${of(dish)} est à jeter.` }
        : { strong: `Tu les as mangées ${when} ?`, after: ` Tes ${count} parts ${of(dish)} sont à jeter.` },
    /** « Sors une part… » au singulier est proposé. */
    takeOut: (count: number, dish: string, when: string): Phrase => ({ strong: `Sors ${count === 1 ? 'une part' : `${count} parts`} ${of(dish)} pour ${when}.` }),
    /** « Tu n’as rien mangé. » et le pluriel sont proposés. */
    askFate: (count: number, dish: string, noted: 'eaten_other' | 'nothing_eaten' | null): Phrase => ({
      strong: isOne(count) ? `Et ta part ${of(dish)} ?` : `Et tes ${count} parts ${of(dish)} ?`,
      after: noted === null ? '' : { eaten_other: ' Tu as mangé dehors.', nothing_eaten: ' Tu n’as rien mangé.' }[noted],
    }),
    eatToday: (count: number, dish: string): Phrase => ({ strong: `${parts(count)} ${of(dish)}`, after: ' à manger aujourd’hui.' }),
    /** « Une part au frais. » et « Le frigo est vide. » sont proposés. */
    allFresh: (count: number, nothingToTakeOut: boolean): Phrase => {
      if (count === 0) return { strong: 'Le frigo est vide.', after: nothingToTakeOut ? ' Rien à sortir.' : '' }
      return { strong: count === 1 ? 'Une part au frais.' : `${count} parts au frais.`, after: nothingToTakeOut ? ' Rien à sortir.' : ' Rien à jeter !' }
    },
  },
} as const
