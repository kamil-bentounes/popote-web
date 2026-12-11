// Les phrases des réglages du budget (spec du monde Budget, § 12 et § 12.1), au mot près. Les montants et les mois arrivent déjà
// écrits (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien.
import type { Phrase } from './budget'

export const budgetSettings = {
  pageTitle: 'Réglages du budget · Popote',
  heading: 'Réglages du budget',
  backToBudget: 'Retour au budget',
  bubble: { strong: 'Réglages du budget.', after: ' Tout ce qu’on a posé ensemble est ici. Tu changes ce que tu veux.' } satisfies Phrase,
  list: 'Les réglages',

  incomes: {
    name: 'Revenus',
    /** « 2 600 € et 1 400 € nets par mois », le sien d'abord. */
    perMonth: (amounts: readonly string[]) => (amounts.length === 1 ? `${amounts[0]} net par mois` : `${amounts.join(' et ')} nets par mois`),
    change: 'Changer le mien',
    field: 'Ton revenu net par mois',
    invalid: 'Un montant de 0 à 99 999 €.',
    confirm: 'C’est bon',
    cancel: 'Annuler',
  },
  sharedCharges: {
    name: 'Charges à deux',
    perMonth: (count: number, amount: string) => `${count} ${count === 1 ? 'charge' : 'charges'}, ${amount} par mois`,
    none: 'Aucune charge à deux.',
  },
  memory: { name: 'Mémoire', text: 'Je garde vos opérations 1 an, puis seulement les totaux de chaque mois.' },

  /** Ce qui touche aux virements, tant qu'une proposition attend (§ 12.1) : une seule à la fois. */
  waitingFor: (name: string) => `En attente de ${name}`,
  waitingForMe: 'En attente de ta réponse',

  proposal: {
    name: 'La proposition',
    /** « C'est proposé à Léa. Si c'est d'accord, à partir de décembre : toi 714 €, Léa 357 €. » */
    proposed: (name: string, month: string, transfers: string | null): Phrase => ({
      strong: `C’est proposé à ${name}.`,
      after: transfers === null ? undefined : ` Si c’est d’accord, à partir de ${month} : ${transfers}.`,
    }),
    /** Dans une phrase : « à partir de décembre : toi 714 €, Léa 357 € ». */
    you: 'toi',
    withdraw: 'Retirer ma proposition',
    fromPartner: (author: string): Phrase => ({ strong: `${author} propose un changement.` }),
    see: 'Voir',
    /** « Léa a dit non pour ton revenu à 2 800 €. », ou seulement « Léa a dit non. » */
    refused: (name: string, what: string | null): Phrase => ({ strong: `${name} a dit non`, after: what === null ? '.' : ` pour ${what}.` }),
    myIncome: (amount: string) => `ton revenu à ${amount}`,
  },
} as const
