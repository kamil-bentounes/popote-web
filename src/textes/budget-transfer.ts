import type { Phrase } from './budget'

/** Le virement du mois et l'accord de l'autre (spec du monde Budget, § 7 et § 12.1) : les boutons de la bulle et ce qu'elle dit après. */
export const budgetTransfer = {
  done: 'C’est fait',
  notYet: 'Pas encore fait',
  remind: 'Lui rappeler',
  reminded: { strong: 'Rappel parti.', after: ' Sur son téléphone, sans aucun montant.' } satisfies Phrase,
  /** Le rappel du jour, parti avant cette page (rechargée, ou un autre appareil) : le suivant, demain (§ 7). */
  remindedToday: { strong: 'Rappel déjà parti aujourd’hui.', after: ' Un seul par jour.' } satisfies Phrase,
  agree: 'D’accord',
  /** Sous « D’accord » : l'écran des réglages, où l'autre relit le budget posé et corrige son revenu (§ 12.1). */
  seeDetail: 'Voir le détail',
  refuse: 'Non',
  /** Hors spec : sous « Léa a dit non », l'auteur dit qu'il l'a lu, et la bulle passe à la suite. */
  understood: 'Compris',
  /** « Le mois est payé ! 1 063 € sur le compte, à vous deux. » : la somme reçue, que l'API donne. */
  monthPaid: (amount: string): Phrase => ({ strong: 'Le mois est payé\u202f!', after: ` ${amount} sur le compte, à vous deux.` }),
  /** Deux virements du même montant, un seul crédit arrivé : chacun dit si c'est le sien. */
  tie: (amount: string): Phrase => ({ strong: `Un virement de ${amount} est arrivé.`, after: ' C’est le tien\u202f?' }),
  tieMine: 'Oui, c’est le mien',
  tieNotMine: 'Non',

  /** Les trois cas d'une écriture (spec du monde Budget, § 18 ; spec « Aujourd'hui », § 5), jamais confondus. */
  write: {
    pending: 'En attente.',
    checking: 'Je vérifie…',
    uncertain: 'Pas sûr que ce soit noté.',
    verify: 'Vérifier',
    refused: 'Pas noté.',
    stale: 'Ton virement a changé entre-temps\u202f: le voici à jour.',
    planStale: 'Le budget a changé entre-temps\u202f: le voici à jour.',
    closed: 'Cette proposition n’attend plus de réponse.',
    proposed: 'Un changement attend d’abord une réponse.',
    retry: 'Réessayer',
  },
} as const
