// Les phrases du point du mois (spec du monde Budget, § 10), au mot près. Les montants, les mois et les jours arrivent déjà écrits
// (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien. Les phrases que la spec ne donne pas sont
// marquées « hors spec » : elles attendent sa réponse (journal des questions).
import { budget, type Phrase } from './budget'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'

/** « de novembre », « d’octobre » : l'élision devant une voyelle. */
const of = (word: string) => (/^[aeiouàâäéèêëîïôöùûü]/i.test(word) ? `d’${word}` : `de ${word}`)
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
/** « les 60 € de novembre » : un reste, que la bulle dit refusé. */
const leftoverOf = (amount: string, months: string) => `les ${amount} ${of(months)}`

export const point = {
  /** Ce que dit la bulle de l'écran Budget quand l'autre refuse ma réponse au reste (« Léa a dit non pour les 60 € de novembre. »). */
  refusedLeftover: leftoverOf,
  heading: (month: string) => `Le point ${of(month)}`,
  /** Le titre avant la réponse, quand le mois n'est pas encore connu. */
  headingLoading: 'Le point',
  backToBudget: 'Retour au budget',
  /** Hors spec : ce que dit la bulle avant la réponse (comme « Je lis le budget… »). */
  loading: 'Je lis le point…',
  postsHeading: (month: string) => `Les postes ${of(month)}`,
  fixed: 'Charges fixes',
  /** Hors spec : ce qui est rangé « Autre », net (la spec l'écrit au § 8 sans le montrer au point). */
  otherSpent: 'Autres dépenses',
  otherReceived: 'Autres rentrées',
  even: 'pile',
  /** Hors spec : le lecteur d'écran entend l'écart sous le prévu en mots (« −30 » à l'œil). */
  under: (amount: string) => `${amount} de moins`,
  over: (amount: string) => `dépassé de ${amount}`,
  cushion: (amount: string) => `Dans le coussin\u202f: ${amount}`,
  /** § 10 : ce qu'un « Le reprendre » n'a pas repris va au coussin, « et Popote le dit » ; le coussin le compte déjà avant la validation. */
  cushionWithUntaken: (amount: string, untaken: string) => `Dans le coussin\u202f: ${amount}, dont ${untaken} du reste pas repris`,
  /** Le point validé : ce qui en est sorti depuis (un manque) ne laisse pas dire « dont ». */
  cushionThenUntaken: (amount: string, untaken: string) => `Dans le coussin\u202f: ${amount}. ${untaken} du reste pas repris y sont allés.`,
  /** `day` : « 30 », ou « 17 décembre » hors du mois du point. */
  readOn: (day: string, time: string) => `Chiffres lus le ${day} à ${time}`,
  refresh: 'Actualiser',
  toDecide: (amount: string) => `${amount} à décider`,
  /** Hors spec : le point validé par l'un pendant que l'autre décidait (`409 point_valide`) ; rien de ce geste n'est noté. */
  settledBy: (name: string, month: string) => `${name} a déjà rangé ${month}.`,
  settledByMe: (month: string) => `Tu as déjà rangé ${month}.`,

  bubble: {
    leftover: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)} est bouclé\u202f!`, after: ` ${amount} n’ont pas été dépensés.` }),
    shortfall: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)} a coûté ${amount} de plus.` }),
    /** Hors spec : ni reste ni manque. */
    even: (month: string): Phrase => ({ strong: `${capitalized(month)} est bouclé\u202f!`, after: ' Pile ce qui était prévu.' }),
    done: (month: string, nextMonth: string, day: number): Phrase => ({
      strong: `${capitalized(month)} est rangé\u202f!`,
      after: ` Le virement ${of(nextMonth)} sera prêt le ${day === 1 ? '1er' : day}.`,
    }),
    /** Hors spec, comme la suivante : le mois rangé rappelle comment son manque a été réglé. */
    covered: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)} est rangé\u202f!`, after: ` Les ${amount} ont été pris sur le coussin.` }),
    paidMore: (month: string, amount: string, effective: string): Phrase => ({
      strong: `${capitalized(month)} est rangé\u202f!`,
      after: ` Les ${amount} de plus s’ajoutent au virement ${of(effective)}.`,
    }),
    /** Hors spec, comme la suivante : le mois rangé rappelle ce qui a été décidé de son reste. */
    taken: (month: string, shares: string): Phrase => ({ strong: `${capitalized(month)} est rangé\u202f!`, after: ` Chacun reprend sa part\u202f: ${shares}.` }),
    deducted: (month: string, amount: string, effective: string): Phrase => ({
      strong: `${capitalized(month)} est rangé\u202f!`,
      after: ` Les ${amount} sont déduits du virement ${of(effective)}.`,
    }),
    /** Un virement du mois n'est pas arrivé, le point l'attend (§ 10) ; `partner` nul, c'est le mien (hors spec, comme la suivante). */
    waitsForTransfer: (month: string, partner: string | null, amount: string): Phrase => ({
      strong: `Le point ${of(month)} attend ${partner === null ? 'ton virement' : `le virement ${of(partner)}`}\u202f:`,
      after: ` il en manque ${amount}.`,
    }),
    /** Hors spec : les deux virements du mois manquent. */
    waitsForBothTransfers: (month: string, mine: string, partner: string, theirs: string): Phrase => ({
      strong: `Le point ${of(month)} attend vos deux virements\u202f:`,
      after: ` il manque ${mine} du tien et ${theirs} de celui ${of(partner)}.`,
    }),
    proposed: (partner: string): Phrase => ({ strong: `C’est proposé à ${partner}.` }),
    refused: (partner: string, amount: string, months: string): Phrase => ({ strong: `${partner} a dit non`, after: ` pour ${leftoverOf(amount, months)}.` }),
    /** Hors spec : la proposition de « Verser plus », sur le modèle de celle du reste ; sans parts quand l'API ne les donne plus. */
    payMoreProposal: (author: string, amount: string, month: string, shares: string | null): Phrase => ({
      strong: `${author} propose\u202f:`,
      after: ` verser les ${amount} de plus ${of(month)}.${shares === null ? '' : ` ${shares}.`} D’accord\u202f?`,
    }),
    rule: {
      cushion: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)}\u202f:`, after: ` les ${amount} vont au coussin, comme d’habitude.` }),
      /** Hors spec, comme la suivante : la spec ne donne que la phrase du coussin. */
      take: (month: string, amount: string): Phrase => ({ strong: `${capitalized(month)}\u202f:`, after: ` chacun reprend sa part des ${amount}, comme d’habitude.` }),
      deduct: (month: string, amount: string, effective: string): Phrase => ({
        strong: `${capitalized(month)}\u202f:`,
        after: ` les ${amount} sont déduits ${of(effective)}, comme d’habitude.`,
      }),
    },
  },

  leftover: {
    question: (amount: string) => `Les ${amount} qui restent\u202f?`,
    take: 'Le reprendre',
    cushion: 'Le garder en coussin',
    deduct: 'Le déduire',
    always: 'Toujours pareil',
    takeSaid: (shares: string): Phrase => ({
      strong: 'Chacun reprend sa part.',
      after: ` ${shares}. Vous faites le virement vers vos comptes perso\u202f: je ne vire jamais.`,
    }),
    takeShare: (name: string, amount: string) => `${name}\u202f: ${amount}`,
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
