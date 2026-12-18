// Les phrases d'une dépense en liquide et d'une avance (spec du monde Budget, § 9 et § 6), au mot près. Les montants, les mois et les
// jours arrivent déjà écrits (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien. Les phrases que la spec
// ne donne pas (un refus du Budget, l'annulation) sont marquées « proposée » et notées en QUESTION au journal.
import type { Phrase } from './budget'
import { elides } from './today'
import { of } from './week'

/** « L’électricité » ; sans voyelle devant, « La charge Internet » : la charge est toujours féminine, l'accord suit. */
const theCharge = (label: string, lower: string) => (elides(label) || /^h/i.test(label) ? `L’${lower}` : `La charge ${label}`)

export const advances = {
  /** Le bloc d'une dépense ou d'une avance dans le fil de Popote : sa phrase vient du serveur, qui la tire du Budget. */
  block: {
    validate: 'Valider',
    modify: 'Modifier',
    reimburse: 'Me rembourser plutôt',
    /** Le Budget la refuse entre-temps (`409 avance_refusee`) : rien n'est noté. Proposées, sauf « déjà passée ». */
    refused: {
      alreadyPassed: (label: string, lower: string): Phrase => ({ strong: `${theCharge(label, lower)} est déjà passée`, after: ' sur le compte joint\u202f: je ne note rien.' }),
      alreadyAdvanced: (label: string, lower: string): Phrase => ({ strong: `${theCharge(label, lower)} a déjà son avance`, after: ' ce mois-ci\u202f: je ne note rien.' }),
      budgetNotSet: { strong: 'Le budget n’est pas encore posé\u202f:', after: ' je ne peux rien y noter.' } satisfies Phrase,
      emptySeat: { strong: 'L’autre place du budget n’a encore personne\u202f:', after: ' je ne note rien.' } satisfies Phrase,
      other: { strong: 'Le Budget ne l’a pas prise\u202f:', after: ' je ne note rien.' } satisfies Phrase,
    },
  },

  outcome: {
    /** « **Le compte joint te doit 20 €.** Retirés de ton virement de décembre. » */
    owedDeducted: (amount: string, month: string): Phrase => ({ strong: `Le compte joint te doit ${amount}.`, after: ` Retirés de ton virement de ${month}.` }),
    /** « **L'électricité est déjà passée** sur le compte joint, le 10. » */
    alreadyPassed: (label: string, lower: string, day: number): Phrase => ({
      strong: `${theCharge(label, lower)} est déjà passée`,
      after: ` sur le compte joint, le ${day === 1 ? '1er' : day}.`,
    }),
    /** « Pas deux fois », la charge déjà avancée ce mois-ci (proposée) : « **L'électricité a déjà son avance** ce mois-ci. » */
    alreadyAdvanced: (label: string, lower: string): Phrase => ({ strong: `${theCharge(label, lower)} a déjà son avance`, after: ' ce mois-ci.' }),
    /** Une avance sans virement d'où se retirer : ce que doit le compte joint, seul. */
    owed: (amount: string): Phrase => ({ strong: `Le compte joint te doit ${amount}.` }),
  },

  repeat: {
    question: { before: 'Tant que ces prélèvements partent de ton compte, ', strong: 'je le refais chaque mois\u202f?' } satisfies Phrase,
    yes: 'Oui, chaque mois',
    once: 'Juste cette fois',
    every: { strong: 'D’accord.', after: ' Préviens-moi quand ils partiront du compte joint.' } satisfies Phrase,
    /** « Juste cette fois » (proposée). */
    justOnce: { strong: 'D’accord.', after: ' Juste ce mois-ci.' } satisfies Phrase,
  },

  card: {
    /** « **Tu as avancé 102,40 €.** Décembre : 588,60 € à verser. » (§ 6) */
    advanced: (who: string | null, amount: string): string => (who === null ? `Tu as avancé ${amount}.` : `${who} a avancé ${amount}.`),
    next: (month: string, amount: string) => ` ${month}\u202f: ${amount} à verser.`,
    /** « Son virement de janvier : 1 071 € » (proposée) : le virement d'après de l'autre, qu'on ne lise pas comme le sien. */
    partnerNext: (month: string, amount: string) => ` Son virement ${of(month)}\u202f: ${amount}.`,
  },

  confirm: {
    /** « **Sam dit que tu as payé : Restaurants, 45 €.** C'est ça ? » (proposée : l'API nomme les postes et les charges payés, pas ce que Sam a dit). */
    question: (who: string, labels: string, amount: string): Phrase => ({ strong: `${who} dit que tu as payé\u202f: ${labels}, ${amount}.`, after: ' C’est ça\u202f?' }),
    /** Les deux réponses (proposées). */
    yes: 'Oui, c’est ça',
    no: 'Non',
    confirmed: { strong: 'C’est compté.', after: ' Merci.' } satisfies Phrase,
    refused: { strong: 'D’accord.', after: ' Je ne la compte pas.' } satisfies Phrase,
  },

  cancel: {
    /**
     * Le bouton d'une ligne de « Les dernières opérations » (proposée), avec ce qu'il annule pour le lecteur d'écran : le montant et
     * le jour distinguent deux avances du même poste.
     */
    open: 'Annuler',
    openFor: (label: string, amount: string, day: string) => `Annuler\u202f: ${label}, ${amount}, ${day}`,
    question: { strong: 'L’annuler\u202f?', after: ' Le poste et ton prochain virement reviennent comme avant.' } satisfies Phrase,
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
      strong: 'Payée deux fois\u202f?',
      after: ` ${theCharge(label, lower)} est passée sur le compte joint, et ${payer === null ? 'tu m’avais dit l’avoir payée de ton compte' : `${payer} m’avait dit l’avoir payée de son compte`}.`,
    }),
    paidTwice: 'Oui, deux fois',
    mistaken: 'Je m’étais trompé',
    kept: { before: 'Je garde les deux. Si on te rembourse, dis-le-moi\u202f: j’annulerai ton avance.', strong: '' } satisfies Phrase,
    /** « Je m'étais trompé » (proposée). */
    cancelled: { strong: 'C’est annulé.', after: ' Ton avance est retirée, ton prochain virement est recalculé.' } satisfies Phrase,
  },
} as const
