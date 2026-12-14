// Les phrases du point du mois (spec du monde Budget, § 10), au mot près. Les montants, les mois et les jours arrivent déjà écrits
// (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien. Les phrases que la spec ne donne pas sont
// marquées « hors spec » : elles attendent sa réponse (journal des questions).
import { budget, type Phrase } from './budget'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'

/** « de novembre », « d’octobre » : l'élision devant une voyelle. */
const of = (word: string) => (/^[aeiouàâäéèêëîïôöùûü]/i.test(word) ? `d’${word}` : `de ${word}`)
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export const point = {
  heading: (month: string) => `Le point ${of(month)}`,
  /** Le titre avant la réponse, quand le mois n'est pas encore connu. */
  headingLoading: 'Le point',
  backToBudget: 'Retour au budget',
  /** Hors spec : ce que dit la bulle avant la réponse (comme « Je lis le budget… »). */
  loading: 'Je lis le point…',
  postsHeading: (month: string) => `Les postes ${of(month)}`,
  fixed: 'Charges fixes',
  even: 'pile',
  /** Hors spec : le lecteur d'écran entend l'écart sous le prévu en mots (« −30 » à l'œil). */
  under: (amount: string) => `${amount} de moins`,
  over: (amount: string) => `dépassé de ${amount}`,
  cushion: (amount: string) => `Dans le coussin : ${amount}`,
  readOn: (day: number, time: string) => `Chiffres lus le ${day === 1 ? '1er' : day} à ${time}`,
  refresh: 'Actualiser',
  toDecide: (amount: string) => `${amount} à décider`,

  bubble: {
    leftover: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)} est bouclé !`, after: ` ${amount} n’ont pas été dépensés.` }),
    shortfall: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)} a coûté ${amount} de plus.` }),
    /** Hors spec : ni reste ni manque. */
    even: (month: string): Phrase => ({ strong: `${capitalized(month)} est bouclé !`, after: ' Pile ce qui était prévu.' }),
    done: (month: string, nextMonth: string, day: number): Phrase => ({
      strong: `${capitalized(month)} est rangé !`,
      after: ` Le virement ${of(nextMonth)} sera prêt le ${day === 1 ? '1er' : day}.`,
    }),
    proposed: (partner: string): Phrase => ({ strong: `C’est proposé à ${partner}.` }),
    refused: (partner: string, amount: string, months: string): Phrase => ({ strong: `${partner} a dit non`, after: ` pour les ${amount} ${of(months)}.` }),
    /** Hors spec : la proposition de « Verser plus », sur le modèle de celle du reste ; sans parts quand l'API ne les donne plus. */
    payMoreProposal: (author: string, amount: string, month: string, shares: string | null): Phrase => ({
      strong: `${author} propose :`,
      after: ` verser les ${amount} de plus ${of(month)}.${shares === null ? '' : ` ${shares}.`} D’accord ?`,
    }),
    /**
     * Hors spec : la proposition de l'autre pour le reste. Le contrat ne dit pas encore quelle réponse elle propose (`choice` de la
     * question reste nul tant qu'elle attend) : la phrase de la spec (« Léa propose : le garder en coussin… ») attend qu'il la donne.
     */
    leftoverProposal: (author: string, amount: string, months: string): Phrase => ({
      strong: `${author} propose`,
      after: ` une réponse pour les ${amount} ${of(months)}. D’accord ?`,
    }),
    rule: {
      cushion: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)} :`, after: ` les ${amount} vont au coussin, comme d’habitude.` }),
      /** Hors spec, comme la suivante : la spec ne donne que la phrase du coussin. */
      take: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)} :`, after: ` chacun reprend sa part des ${amount}, comme d’habitude.` }),
      deduct: (month: string, amount: string, effective: string): Phrase => ({
        strong: `${capitalized(month)} :`,
        after: ` les ${amount} sont déduits ${of(effective)}, comme d’habitude.`,
      }),
    },
  },

  leftover: {
    question: (amount: string) => `Les ${amount} qui restent ?`,
    take: 'Le reprendre',
    cushion: 'Le garder en coussin',
    deduct: 'Le déduire',
    always: 'Toujours pareil',
    takeSaid: (shares: string): Phrase => ({
      strong: 'Chacun reprend sa part.',
      after: ` ${shares}. Vous faites le virement vers vos comptes perso : je ne vire jamais.`,
    }),
    takeShare: (name: string, amount: string) => `${name} : ${amount}`,
    cushionSaid: { strong: 'Un coussin.', after: ' Ils restent sur le compte, pour un mois plus cher.' } satisfies Phrase,
    deductSaid: (shares: string, month: string): Phrase => ({ strong: 'Moins à verser.', after: ` ${shares}, en ${month}.` }),
    /** La spec dit « pour elle » : le genre de l'autre n'est pas connu, son prénom le remplace. */
    deductShare: (amount: string, who: string | null) => `${amount} de moins pour ${who ?? 'toi'}`,
  },

  shortfall: {
    payMore: 'Verser plus',
    cover: 'Prendre sur le coussin',
    /** Hors spec, comme `coverSaid` : l'effet de chaque choix, sur le modèle des réponses du reste. */
    payMoreSaid: (shares: string, month: string): Phrase => ({ strong: 'Plus à verser.', after: ` ${shares}, en ${month}.` }),
    payMoreShare: (amount: string, who: string | null) => `${amount} de plus pour ${who ?? 'toi'}`,
    coverSaid: { strong: 'Sur le coussin.', after: ' Aucun virement ne change.' } satisfies Phrase,
  },

  bottom: {
    choose: (amount: string) => `Choisis pour les ${amount}`,
    propose: 'Proposer',
    noted: 'C’est noté',
  },

  answer: {
    accept: budget.bubble.accept,
    refuse: budget.bubble.refuse,
  },

  /** Hors spec : le renvoi vers les opérations à ranger (« Les opérations encore à ranger se rangent d'abord »). */
  toSortFirst: (count: number): Phrase => ({ strong: `${count} ${isOne(count) ? 'opération' : 'opérations'}`, after: ' à ranger d’abord.' }),
  see: 'Voir',
} as const
