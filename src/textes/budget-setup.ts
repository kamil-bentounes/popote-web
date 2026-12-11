// Les phrases de la mise en place du budget (spec du monde Budget, § 5 et § 18), au mot près. Les montants arrivent déjà écrits
// (`src/budget/amount.ts`) : ce catalogue ne formate rien.
import type { Phrase } from './budget'

export const budgetSetup = {
  pageTitle: 'Poser le budget · Popote',
  heading: 'Poser le budget',
  steps: {
    name: 'Les étapes',
    incomes: 'Revenus',
    charges: 'Charges',
    share: 'Partage',
    bank: 'Banque',
    done: 'faite',
    current: 'en cours',
  },

  bubble: {
    incomes: { strong: 'On pose le budget ?', after: ' Dis-moi vos revenus nets, à tous les deux.' },
    noted: { strong: 'Noté !', after: ' Les charges, maintenant : un thème à la fois.' },
    /** Une écriture refusée parce que le brouillon a changé ailleurs (§ 5, « À deux en même temps »). */
    changedBy: (name: string): Phrase => ({ strong: `${name} vient de changer le budget.`, after: ' Je te montre.' }),
  },

  incomes: {
    name: 'Les revenus',
    earns: (name: string) => `${name} gagne`,
    /** Sa propre place sans prénom : le compte n'en a pas encore. */
    youEarn: 'Tu gagnes',
    you: 'Toi',
    unknown: '?',
    invalid: 'Un montant de 0 à 99 999 €.',
    otherName: 'Et l’autre, son prénom ?',
    otherNameInvalid: 'Un prénom, en lettres : 30 au plus.',
  },

  /** Les trois cas d'une écriture (spec du monde Budget, § 18 ; spec « Aujourd'hui », § 5), jamais confondus. */
  write: {
    pending: 'En attente.',
    checking: 'Je vérifie…',
    uncertain: 'Pas sûr que ce soit noté.',
    verify: 'Vérifier',
    refused: 'Pas noté.',
    retry: 'Réessayer',
  },
} as const
