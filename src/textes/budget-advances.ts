// Les phrases d'une dépense en liquide et d'une avance (spec du monde Budget, § 9 et § 6), au mot près. Les montants, les mois et les
// jours arrivent déjà écrits (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien. Les phrases que la spec
// ne donne pas (le report, l'avance dite pour l'autre, l'annulation) sont marquées « proposée » et notées en QUESTION au journal.
import type { Phrase } from './budget'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'

const NUMBERS = ['Zéro', 'Une', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf', 'Dix']
const counted = (count: number) => NUMBERS[count] ?? String(count)

/** « L’électricité » ; sans voyelle devant, « La charge Internet » : la charge est toujours féminine, l'accord suit. */
const theCharge = (label: string, lower: string) => (/^[aeiouyàâäéèêëîïôöùûüh]/i.test(label) ? `L’${lower}` : `La charge ${label}`)

export const advances = {
  block: {
    understood: 'Si j’ai bien compris :',
    /** « Courses, au marché » */
    expenseLine: (post: string, place: string | null) => (place === null ? post : `${post}, ${place}`),
    /** « En liquide, payé par toi » ; de son compte : « Payé par Léa ». */
    paidBy: (cash: boolean, payer: string | null) => {
      const who = payer === null ? 'toi' : payer
      return cash ? `En liquide, payé par ${who}` : `Payé par ${who}`
    },
    /** « Trois charges à deux, payées par toi : » */
    charges: (count: number, payer: string | null): string =>
      `${counted(count)} ${isOne(count) ? 'charge à deux, payée' : 'charges à deux, payées'} par ${payer ?? 'toi'} :`,
    /** « Le compte joint te doit » ; pour l'autre : « Le compte joint doit à Léa » (proposée). */
    owes: (payer: string | null) => (payer === null ? 'Le compte joint te doit' : `Le compte joint doit à ${payer}`),
    /** « Je les retire de ton virement de décembre : **588,60 €** au lieu de 691 €. » */
    deduct: (count: number, month: string, after: string, before: string): Phrase => ({
      before: `Je ${isOne(count) ? 'la' : 'les'} retire de ton virement de ${month} : `,
      strong: after,
      after: ` au lieu de ${before}.`,
    }),
    /** Une avance plus grande que le virement (proposée) : « Le reste, 109 €, passe sur janvier. » */
    carried: (amount: string, month: string) => `Le reste, ${amount}, passe sur ${month}.`,
    validate: 'Valider',
    modify: 'Modifier',
    reimburse: 'Me rembourser plutôt',
  },

  outcome: {
    /** « **Le compte joint te doit 20 €.** Retirés de ton virement de décembre. » */
    owedDeducted: (amount: string, month: string): Phrase => ({ strong: `Le compte joint te doit ${amount}.`, after: ` Retirés de ton virement de ${month}.` }),
    /** « **C'est noté.** Courses : 345 € sur 500. » */
    noted: (post: string, spent: string, planned: string): Phrase => ({ strong: 'C’est noté.', after: ` ${post} : ${spent} sur ${planned}.` }),
    /** « **C'est compté.** En décembre, tu verses 588,60 €. » */
    counted: (month: string, amount: string): Phrase => ({ strong: 'C’est compté.', after: ` En ${month}, tu verses ${amount}.` }),
    /** Une avance plus grande que le virement (proposée). */
    countedCarried: (month: string, amount: string, carried: string, carryMonth: string): Phrase => ({
      strong: 'C’est compté.',
      after: ` En ${month}, tu verses ${amount}. Le reste, ${carried}, passe sur ${carryMonth}.`,
    }),
    /** Dite pour l'autre (proposée) : rien ne change pour lui avant sa confirmation. */
    pendingConfirmation: (payer: string): Phrase => ({ strong: 'C’est noté.', after: ` ${payer} le confirmera : rien ne change pour ${payer} d’ici là.` }),
    /** « **L'électricité est déjà passée** sur le compte joint, le 10. » */
    alreadyPassed: (label: string, lower: string, day: number): Phrase => ({
      strong: `${theCharge(label, lower)} est déjà passée`,
      after: ` sur le compte joint, le ${day === 1 ? '1er' : day}.`,
    }),
    /** « Pas deux fois », la charge déjà avancée ce mois-ci (proposée) : « **L'électricité a déjà son avance** ce mois-ci. » */
    alreadyAdvanced: (label: string, lower: string): Phrase => ({ strong: `${theCharge(label, lower)} a déjà son avance`, after: ' ce mois-ci.' }),
    /** Une avance sans virement d'où se retirer : ce que doit le compte joint, seul. */
    owed: (amount: string): Phrase => ({ strong: `Le compte joint te doit ${amount}.` }),
    /** « **D'accord.** Vire-toi 102,40 € depuis le compte joint, je le verrai passer. » */
    reimburse: (amount: string): Phrase => ({ strong: 'D’accord.', after: ` Vire-toi ${amount} depuis le compte joint, je le verrai passer.` }),
  },

  repeat: {
    question: { before: 'Tant que ces prélèvements partent de ton compte, ', strong: 'je le refais chaque mois ?' } satisfies Phrase,
    yes: 'Oui, chaque mois',
    once: 'Juste cette fois',
    every: { strong: 'D’accord.', after: ' Préviens-moi quand ils partiront du compte joint.' } satisfies Phrase,
    /** « Juste cette fois » (proposée). */
    justOnce: { strong: 'D’accord.', after: ' Juste ce mois-ci.' } satisfies Phrase,
  },

  card: {
    /** « **Tu as avancé 102,40 €.** Décembre : 588,60 € à verser. » (§ 6) */
    advanced: (who: string | null, amount: string): string => (who === null ? `Tu as avancé ${amount}.` : `${who} a avancé ${amount}.`),
    next: (month: string, amount: string) => ` ${month} : ${amount} à verser.`,
    /** Le report (proposée). */
    carried: (amount: string, month: string) => ` Le reste, ${amount}, passe sur ${month}.`,
  },

  confirm: {
    /** « **Sam dit que tu as payé le restaurant, 45 €.** C'est ça ? » */
    question: (who: string, label: string, amount: string): Phrase => ({ strong: `${who} dit que tu as payé ${label}, ${amount}.`, after: ' C’est ça ?' }),
    /** Les deux réponses (proposées). */
    yes: 'Oui, c’est ça',
    no: 'Non',
    confirmed: { strong: 'C’est compté.', after: ' Merci.' } satisfies Phrase,
    refused: { strong: 'D’accord.', after: ' Je ne la compte pas.' } satisfies Phrase,
  },

  cancel: {
    /** Le bouton d'une ligne de « Les dernières opérations » (proposée), avec ce qu'il annule pour le lecteur d'écran. */
    open: 'Annuler',
    openFor: (label: string) => `Annuler : ${label}`,
    question: { strong: 'L’annuler ?', after: ' Le poste et ton prochain virement reviennent comme avant.' } satisfies Phrase,
    yes: 'Oui, l’annuler',
    no: 'Non, la garder',
    done: { strong: 'C’est annulé.', after: ' Le poste et le virement sont revenus comme avant.' } satisfies Phrase,
    /** Une dépense à la main : son mot dans la ligne. */
    expense: 'Dépense à la main',
    advance: 'Avance',
    byWho: (who: string | null) => (who === null ? 'payée par toi' : `payée par ${who}`),
    toConfirm: 'à confirmer',
  },

  doublePayment: {
    /** « **Payée deux fois ?** L'électricité est passée sur le compte joint, et tu m'avais dit l'avoir payée de ton compte. » */
    question: (label: string, lower: string, payer: string | null): Phrase => ({
      strong: 'Payée deux fois ?',
      after: ` ${theCharge(label, lower)} est passée sur le compte joint, et ${payer === null ? 'tu m’avais dit l’avoir payée de ton compte' : `${payer} m’avait dit l’avoir payée de son compte`}.`,
    }),
    paidTwice: 'Oui, deux fois',
    mistaken: 'Je m’étais trompé',
    kept: { before: 'Je garde les deux. Si on te rembourse, dis-le-moi : j’annulerai ton avance.', strong: '' } satisfies Phrase,
    /** « Je m'étais trompé » (proposée). */
    cancelled: { strong: 'C’est annulé.', after: ' Ton avance est retirée, ton prochain virement est recalculé.' } satisfies Phrase,
  },
} as const
