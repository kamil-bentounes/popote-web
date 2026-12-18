// Les phrases des réglages du budget (spec du monde Budget, § 12 et § 12.1), au mot près. Les montants et les mois arrivent déjà
// écrits (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien.
import { budget, of, type Phrase } from './budget'

// Ce que débrancher un compte perso laisse en place (§ 11.6).
const STAYS = 'Tes charges «\u202fà moi\u202f» et les avances que tu as validées restent.'

export const budgetSettings = {
  heading: 'Réglages du budget',
  backToBudget: 'Retour au budget',
  bubble: { strong: 'Réglages du budget.', after: ' Tout ce qu’on a posé ensemble est ici. Tu changes ce que tu veux.' } satisfies Phrase,
  list: 'Les réglages',
  retry: 'Réessayer',

  bank: {
    name: 'Banque',
    /** « Compte joint, branché par Sam. », ou « par toi ». */
    joint: (grantedBy: string) => `Compte joint, branché par ${grantedBy}.`,
    you: 'toi',
    partnerCanTakeOver: (name: string) => `${name} peut le reprendre.`,
    iCanTakeOver: 'Tu peux le reprendre.',
    // Hors spec, comme `stopped` : pas de banque branchée.
    none: 'Le compte joint n’est pas branché.',
    // Hors spec : un accord donné à la banque sans compte choisi (choix abandonné, puis l'accès en place débranché).
    toChoose: 'Le compte joint reste à choisir.',
    partnerToChoose: (name: string) => `${name} n’a pas encore choisi le compte joint.`,
    choose: 'Choisir le compte',
    failed: 'Je n’arrive pas à relire la banque.',
    connect: 'Brancher le compte joint',
    renew: budget.renew,
    takeOver: budget.takeOver,
    changeBank: 'Changer de banque',
    // « Validé », pas « rangé » : une opération rangée sans être validée part avec l'ancienne banque (§ 11.4, B5).
    changeBankConfirm: {
      strong: 'Changer de banque\u202f?',
      after: ' Une fois la nouvelle branchée, je ne lis plus l’ancienne, et j’efface ce qu’elle m’a donné et qui n’est pas validé. Ce qui est validé reste.',
    } satisfies Phrase,
    disconnect: 'Débrancher',
    confirm: {
      strong: 'Débrancher ta banque\u202f?',
      after: ' Je ne lis plus rien, et j’efface ce que ta banque m’a donné et qui n’est pas validé. Ce qui est validé reste.',
    } satisfies Phrase,
    cancel: 'Annuler',
  },
  /** La date de fin d'un accès : « Accès donné jusqu'au 12 mai 2027. » */
  grantedUntil: (day: string) => `Accès donné jusqu’au ${day}.`,
  // Hors spec : un accès arrêté.
  stopped: 'L’accès s’est arrêté.',
  personalAccounts: {
    name: 'Comptes perso',
    none: 'Aucun compte perso branché.',
    failed: 'Je n’arrive pas à relire les comptes perso.',
    /** « Ton compte perso : •••• 4821. », ou « Tes comptes perso : •••• 4821, •••• 0937. » pour un même passage chez la banque. */
    mine: (accounts: readonly string[]) => `${accounts.length === 1 ? 'Ton compte perso' : 'Tes comptes perso'}\u202f: ${accounts.join(', ')}.`,
    masked: (last4: string) => `•••• ${last4}`,
    partner: (name: string) => `Compte perso de ${name}`,
    /** « Débrancher •••• 4821 » : chaque bouton dit son compte. */
    disconnect: (accounts: readonly string[]) => `Débrancher ${accounts.join(', ')}`,
    // Hors spec : § 11.6 dit « Renouveler » et le branchement « depuis la ligne », sans leur texte.
    renew: (accounts: readonly string[]) => `Renouveler ${accounts.join(', ')}`,
    connect: 'Brancher un compte perso',
    /** La confirmation du § 11.6. Hors spec : son pluriel, pour les comptes d'un même passage, qui se débranchent ensemble. */
    confirm: (count: number): Phrase =>
      count === 1
        ? { strong: 'Débrancher ce compte\u202f?', after: ` Je ne lis plus rien, et j’efface toutes ses opérations, rangées ou pas. ${STAYS}` }
        : { strong: 'Débrancher ces comptes\u202f?', after: ` Je ne lis plus rien, et j’efface toutes leurs opérations, rangées ou pas. ${STAYS}` },
  },
  leftover: {
    name: 'Le reste du mois',
    rules: {
      ask: 'On vous le demande chaque mois.',
      take: 'Toujours\u202f: le reprendre.',
      cushion: 'Toujours\u202f: le garder en coussin.',
      deduct: 'Toujours\u202f: le déduire.',
    },
    // Les trois réponses du § 10, puis la question de chaque mois. Hors spec : le titre du choix.
    choices: { take: 'Le reprendre', cushion: 'Le garder en coussin', deduct: 'Le déduire', ask: 'On nous le demande' },
    legend: 'Chaque mois, le reste',
    confirm: 'Proposer',
    cancel: 'Annuler',
    /** « C'est proposé à Léa. À partir du prochain point : « Le garder en coussin ». » (§ 10, à partir du point suivant). */
    proposed: (name: string, choice: string): Phrase => ({ strong: `C’est proposé à ${name}.`, after: ` À partir du prochain point\u202f: «\u202f${choice}\u202f».` }),
    // Hors spec : la proposition de l'autre, à laquelle on répond sur l'écran Budget.
    fromPartner: (name: string, choice: string): Phrase => ({ strong: `${name} propose «\u202f${choice}\u202f».` }),
    failed: 'Je n’arrive pas à relire le reste du mois.',
  },
  share: {
    name: 'Partage',
    /** « Selon les revenus : Sam 65 %, Léa 35 % », la sienne d'abord ; la règle seule quand l'API n'en rend pas les parts. */
    summary: (rule: string, parts: readonly string[] | null) => (parts === null ? rule : `${rule}\u202f: ${parts.join(', ')}`),
    part: (name: string, percent: number) => `${name} ${percent}\u202f%`,
    // Hors spec : sa propre place sans prénom.
    you: 'toi',
    failed: 'Je n’arrive pas à relire les parts.',
    confirm: 'C’est bon',
    cancel: 'Annuler',
  },
  incomes: {
    name: 'Revenus',
    /** « 2 600 € et 1 400 € nets par mois », le sien d'abord. */
    perMonth: (amounts: readonly string[]) => (amounts.length === 1 ? `${amounts[0]} net par mois` : `${amounts.join(' et ')} nets par mois`),
    field: 'Ton revenu net par mois',
    invalid: 'Un montant en euros entiers, de 0 à 99 999 €.',
    confirm: 'C’est bon',
    cancel: 'Annuler',
  },
  sharedCharges: {
    name: 'Charges à deux',
    perMonth: (count: number, amount: string) => `${count} ${count === 1 ? 'charge' : 'charges'}, ${amount} par mois`,
    none: 'Aucune charge à deux.',
  },
  personalCharges: {
    name: 'Charges perso',
    text: 'Les charges de chacun',
    // Hors spec : les titres de la liste par personne (§ 12), et une personne sans charge.
    mine: 'Les tiennes',
    theirs: (name: string) => `Celles de ${name}`,
    none: 'Aucune pour l’instant.',
  },
  // Hors spec : les listes de charges ouvertes se referment, et le catalogue des thèmes peut ne pas se lire.
  charges: { close: 'Fermer', catalogFailed: 'Je n’arrive pas à lire les thèmes.' },
  advances: {
    name: 'Avances',
    /** « 3 charges payées par Sam, chaque mois » ; « 1 charge payée par Léa, chaque mois ». */
    paidBy: (count: number, name: string) => (count === 1 ? `1 charge payée par ${name}, chaque mois` : `${count} charges payées par ${name}, chaque mois`),
    // Hors spec : aucune avance répétée, la lecture en panne, et la liste qui s'ouvre.
    none: 'Aucune charge payée par avance chaque mois.',
    failed: 'Je n’arrive pas à relire les avances.',
    list: 'Les avances répétées',
    /** « Électricité : 60 € chaque mois, avancés par toi » ; « Eau : 25 € chaque mois, avancés par Léa ». */
    advance: (label: string, amount: string, payer: string) => `${label}\u202f: ${amount} chaque mois, avancés par ${payer}`,
    you: 'toi',
    stopText: 'Arrêter',
    stop: (label: string) => `Arrêter l’avance «\u00a0${label}\u00a0»`,
  },
  learned: {
    name: 'Ce que j’ai retenu',
    /** « 1 libellé appris » ; « Plus de 100 libellés appris » tant que toutes les pages ne sont pas lues. */
    count: (count: number, more: boolean) =>
      more ? `Plus de ${count} libellés appris` : count === 0 ? 'Aucun libellé appris.' : `${count} ${count === 1 ? 'libellé appris' : 'libellés appris'}`,
    list: 'Les libellés appris',
    /** « « edf » : Électricité » : le libellé, puis ce qu'il range. */
    rule: (pattern: string, target: string) => `«\u202f${pattern}\u202f»\u202f: ${target}`,
    targets: {
      transfer: (name: string | null) => (name === null ? 'Virement' : `Virement de ${name}`),
      advance_refund: 'Remboursement d’avance',
      not_shared: 'Pas à deux',
      unplanned: 'Pas prévu',
      other: 'Autre',
    },
    remove: (pattern: string) => `Retirer «\u202f${pattern}\u202f»`,
    removeText: 'Retirer',
    more: 'Voir plus',
    failed: 'Je n’arrive pas à les relire.',
  },
  memory: { name: 'Mémoire', text: 'Je garde vos opérations 1 an, puis seulement les totaux de chaque mois.' },

  /** Ce qui touche aux virements, tant qu'une proposition attend (§ 12.1) : une seule à la fois. */
  waitingFor: (name: string) => `En attente de ${name}`,
  waitingForMe: 'En attente de ta réponse',
  // Hors spec : ce que dit une ligne dont le plan porte déjà le changement proposé (0166), le dernier budget accepté valant encore.
  proposed: (summary: string) => `Proposé\u202f: ${summary}`,
  // Hors spec : ce que dit une ligne qui touche aux virements quand le budget est en pause (§ 11.5, « rien n'est à poser à un seul »).
  paused: 'En pause, jusqu’à ce que vous soyez deux.',

  proposal: {
    name: 'La proposition',
    /** « C'est proposé à Léa. Si c'est d'accord, à partir de décembre : toi 714 €, Léa 357 €. », et le rattrapage qu'ils comprennent. */
    proposed: (name: string, month: string, transfers: string | null, catchUp: string | null): Phrase => ({
      strong: `C’est proposé à ${name}.`,
      after: transfers === null ? undefined : ` Si c’est d’accord, à partir ${of(month)}\u202f: ${transfers}.${catchUp === null ? '' : ` ${catchUp}`}`,
    }),
    /** Dans une phrase : « à partir de décembre : toi 714 €, Léa 357 € ». */
    you: 'toi',
    withdraw: 'Retirer ma proposition',
    fromPartner: (author: string): Phrase => ({ strong: `${author} propose un changement.` }),
    see: 'Voir',
    /** « Léa a dit non pour ton revenu à 2 800 €. », ou seulement « Léa a dit non. » */
    refused: (name: string, what: string | null): Phrase => ({ strong: `${name} a dit non`, after: what === null ? '.' : ` pour ${what}.` }),
    myIncome: (amount: string) => `ton revenu à ${amount}`,
    /** `share` : la règle par son nom (« « Moitié-moitié » »), ou les parts de chacun pour « Autre » (« toi 65 %, Léa 35 % »). */
    shareRule: (share: string) => `le partage ${share}`,
    leftoverRule: (choice: string) => `le reste «\u202f${choice}\u202f»`,
    charge: (label: string, amount: string | null) => `la charge «\u202f${label}\u202f»${amount === null ? '' : ` à ${amount}`}`,
    newCharge: (label: string) => `la nouvelle charge «\u202f${label}\u202f»`,
    removedCharge: (label: string) => `retirer «\u202f${label}\u202f»`,
    payMore: (amount: string, month: string) => `les ${amount} de plus ${of(month)}`,
  },
} as const
