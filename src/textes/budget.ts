// Les phrases de l'écran Budget et de sa tuile (spec du monde Budget, § 6 et § 13), au mot près. Les montants, les mois et les jours
// arrivent déjà écrits (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien.
const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'

/** Une phrase dont un morceau est en gras : l'écran la rend par `StrongPhrase`. */
export interface Phrase {
  before?: string
  strong: string
  after?: string
}

export const budget = {
  // Les boutons de l'accès qui s'arrête : la bulle (§ 11.4) et les réglages (§ 12) disent les mêmes mots.
  renew: 'Renouveler',
  takeOver: 'Reprendre',
  heading: 'Budget',
  backToHome: 'Retour à l’accueil',
  settings: 'Réglages du budget',
  loading: 'Je lis le budget…',
  you: 'Toi',
  /** Le prénom manque quand la place de l'autre n'a pas encore de nom (B1 rend `null`). */
  partnerWithoutName: 'L’autre',

  bubble: {
    paused: { strong: 'Le budget est en pause.', after: ' Il reprend quand vous serez deux.' },
    bankAccessExpiring: (days: number): Phrase => ({
      before: 'Mon accès à ta banque ',
      strong: days <= 0 ? 's’arrête aujourd’hui' : `s’arrête dans ${days} ${isOne(days) ? 'jour' : 'jours'}`,
      after: '.',
    }),
    bankAccessStopped: { before: 'Mon accès à ta banque ', strong: 's’est arrêté', after: '.' },
    shareToConfirm: (author: string, share: string | null): Phrase => ({
      strong: `${author} a posé le budget.`,
      after: share === null ? ' D’accord\u202f?' : ` Ta part\u202f: ${share} par mois. D’accord\u202f?`,
    }),
    planChange: (author: string): Phrase => ({ strong: `${author} propose un changement.` }),
    /**
     * « Sam propose un changement. Électricité : 65 € au lieu de 60 €. À partir de décembre : toi 374 €, Sam 694 €. D’accord ? » (§ 12.1),
     * avec le rattrapage que ces virements comprennent (`change.catchUp`).
     */
    planChangeDetail: (author: string, changes: readonly string[], month: string, transfers: string | null, catchUp: string | null): Phrase => ({
      strong: `${author} propose un changement.`,
      after: `${changes.map((change) => ` ${change}`).join('')}${transfers === null ? '' : ` À partir ${of(month)}\u202f: ${transfers}.`}${catchUp === null ? '' : ` ${catchUp}`} D’accord\u202f?`,
    }),
    /** Hors spec : « Sam propose un changement. Le reste du mois : « On nous le demande » au lieu de « Le déduire », à partir du prochain point. D’accord ? » */
    leftoverRuleChange: (author: string, rule: string, current: string): Phrase => ({
      strong: `${author} propose un changement.`,
      after: ` Le reste du mois\u202f: «\u202f${rule}\u202f» au lieu de «\u202f${current}\u202f», à partir du prochain point. D’accord\u202f?`,
    }),
    /** Les phrases de `planChangeDetail`, une par changement ; hors spec, sauf celle d'une charge changée. */
    change: {
      you: 'toi',
      charge: (label: string, costs: string) => `${label}\u202f: ${costs}.`,
      costs: (after: string, before: string) => `${after} au lieu de ${before}`,
      renamed: (before: string, after: string, costs: string | null) => `${before} devient ${after}${costs === null ? '' : `, ${costs}`}.`,
      chargeOther: (label: string) => `${label} change.`,
      added: (label: string, cost: string | null) => `Nouvelle charge\u202f: ${label}${cost === null ? '' : `, ${cost}`}.`,
      removed: (label: string) => `Charge retirée\u202f: ${label}.`,
      myIncome: (after: string, before: string | null) => `Ton revenu\u202f: ${after}${before === null ? '' : ` au lieu de ${before}`}.`,
      income: (name: string, after: string, before: string | null) => `Revenu ${of(name)}\u202f: ${after}${before === null ? '' : ` au lieu de ${before}`}.`,
      /** `after` et `before` : une règle (`ruleName`), ou les parts de chacun pour « Autre » (`shareParts`). */
      shareRule: (after: string, before: string | null) => `Partage\u202f: ${after}${before === null ? '' : ` au lieu de ${before}`}.`,
      ruleName: (name: string) => `«\u202f${name}\u202f»`,
      shareParts: (mine: string, author: string, theirs: string) => `toi ${mine}\u202f%, ${author} ${theirs}\u202f%`,
      shortfall: (amount: string, month: string) => `Verser les ${amount} de plus ${of(month)}.`,
      /**
       * Proposé (§ 4) : « En janvier, ils comprennent 160 € de rattrapage pour Copropriété et 40,50 € pour Taxe foncière. », ce que des
       * charges posées en cours de cycle ajoutent aux virements proposés le mois où ils commencent. Dit aussi à l'auteur, dans les réglages.
       */
      catchUp: (month: string, parts: string) => `En ${month}, ils comprennent ${parts}.`,
      catchUpFirst: (amount: string, label: string) => `${amount} de rattrapage pour ${label}`,
      catchUpOther: (amount: string, label: string) => `${amount} pour ${label}`,
      /** Un changement que l'API écrirait sans ce qu'il faut pour le dire : la bulle ne le tait pas. */
      unreadable: 'Un changement que je ne sais pas dire.',
    },
    /** La proposition que la bulle attend, illisible : sans elle, pas de « D'accord ». */
    proposalUnread: 'Je n’arrive pas à lire la proposition.',
    /**
     * « Sam propose : reprendre les 60 € de novembre. Toi 21 €, Sam 39 €. D’accord ? » (§ 10). Hors spec : « , et toujours pareil »,
     * quand l'accepter en ferait aussi la règle du foyer.
     */
    leftoverProposal: (author: string, choice: 'take' | 'cushion' | 'deduct', always: boolean, amount: string, months: string, shares: string | null): Phrase => ({
      strong: `${author} propose\u202f:`,
      after: ` ${LEFTOVER_CHOICE[choice]} les ${amount} ${of(months)}${always ? ', et toujours pareil' : ''}.${shares === null ? '' : ` ${shares}.`} D’accord\u202f?`,
    }),
    monthReview: (month: string): Phrase => ({ strong: `${capitalized(month)} est bouclé\u202f!`, after: ' On fait le point\u202f?' }),
    transferPrepared: (month: string, amount: string): Phrase => ({
      strong: `${capitalized(month)} se prépare\u202f:`,
      after: ` ton virement est prêt, ${amount} à verser sur le compte joint avant le 1er.`,
    }),
    transferNewMonth: (amount: string): Phrase => ({ strong: 'Nouveau mois\u202f:', after: ` verse ${amount} sur le compte joint.` }),
    /** Le virement d'un mois passé, qui reste dû (§ 4, « Un virement en retard reste dû »). */
    transferLate: (month: string, amount: string): Phrase => ({ strong: `Ton virement ${of(month)} est en retard\u202f:`, after: ` verse ${amount} sur le compte joint.` }),
    transferOtherPaid: (me: string | null, amount: string): Phrase => ({
      strong: me === null ? 'Bonjour\u202f!' : `Bonjour ${me}\u202f!`,
      after: ` À toi\u202f: ${amount} à verser.`,
    }),
    transferAnnounced: { strong: 'Merci\u202f!', after: ' Je regarde ce soir s’il est arrivé.' },
    /** Sans banque, « C'est fait » tient lieu de reçu (§ 3) : aucune lecture à promettre. Proposée. */
    transferAnnouncedWithoutBank: { strong: 'Merci\u202f!', after: ' Je le compte comme versé.' },
    transferReceivedOtherPending: (amount: string, partner: string): Phrase => ({
      strong: `${amount} bien reçus.`,
      after: ` ${partner} n’a pas encore versé.`,
    }),
    /** L'autre a dit « C'est fait » (ou son compte perso l'a montré), sans que son virement soit encore lu sur le compte joint. */
    transferReceivedOtherAnnounced: (amount: string, partner: string): Phrase => ({
      strong: `${amount} bien reçus.`,
      after: ` ${partner} a annoncé le sien\u202f: je regarde ce soir s’il est arrivé.`,
    }),
    /** Spec § 7 : le virement est reçu quand la somme de ses crédits atteint le montant attendu ; en dessous, ce qui manque. */
    transferPartlyReceived: (received: string, expected: string, missing: string): Phrase => ({
      strong: `${received} reçus sur ${expected}.`,
      after: ` Il manque ${missing}.`,
    }),
    transferReceivedOtherPartly: (amount: string, partner: string, received: string, expected: string): Phrase => ({
      strong: `${amount} bien reçus.`,
      after: ` ${partner} a versé ${received} sur ${expected}.`,
    }),
    toSort: (count: number): Phrase => ({ strong: `${count} ${isOne(count) ? 'opération' : 'opérations'}`, after: ' à ranger ce soir.' }),
    /**
     * `since` : de quand datent les chiffres (« d’hier soir », « du 1er nov. »), nul quand la banque n'a jamais été lue. Le point
     * d'une abréviation finit aussi la phrase.
     */
    bankUnreachable: (since: string | null): Phrase => ({
      strong: 'Ta banque ne répond pas.',
      after: `${since === null ? '' : ` Tes chiffres datent ${since}${since.endsWith('.') ? '' : '.'}`} Je réessaie cette nuit.`,
    }),
    figuresFrom: {
      yesterdayEvening: 'd’hier soir',
      yesterday: (time: string) => `d’hier, ${time}`,
      today: (time: string) => `de ${time}`,
      on: (day: string) => `du ${day}`,
    },
    allSorted: { strong: 'Tout est rangé.' },
    /** Au retour de « Tout valider » (§ 8) : le gras de « Tout est rangé. » devient une fête. */
    justSorted: 'Tout est rangé\u202f!',
    /** Le lien de la bulle vers l'écran « À ranger ». */
    see: 'Voir',
    /** Le bouton sous la bulle du point à faire (§ 10) : il mène à l'écran du point. */
    review: 'Faire le point',
    /** Les réponses à la proposition de l'autre, sous la bulle (§ 10 et § 12.1). */
    accept: 'D’accord',
    refuse: 'Non',
    allSortedRemaining: (amount: string, month: string): Phrase => ({ strong: 'Tout est rangé.', after: ` ${amount} pour finir ${month}.` }),
    allSortedShortfall: (amount: string, month: string): Phrase => ({ strong: 'Tout est rangé.', after: ` Il manque ${amount} pour finir ${month}.` }),
    /**
     * Sans banque, rien ne se range : les dépenses se disent à Popote (§ 3). Proposées. Au repos, son champ est éteint : la bulle
     * n'invite pas à lui parler.
     */
    withoutBank: (resting: boolean): Phrase =>
      resting
        ? { strong: 'Je me repose.', after: ' Tes dépenses pour le foyer se noteront à mon retour.' }
        : { strong: 'Dis-moi tes dépenses pour le foyer\u202f:', after: ' je tiens les comptes.' },
    withoutBankRemaining: (amount: string, month: string, resting: boolean): Phrase => ({
      strong: `${amount} pour finir ${month}.`,
      ...(resting ? {} : { after: ' Dis-moi tes dépenses pour le foyer.' }),
    }),
    withoutBankShortfall: (amount: string, month: string, resting: boolean): Phrase => ({
      strong: `Il manque ${amount} pour finir ${month}.`,
      ...(resting ? {} : { after: ' Dis-moi tes dépenses pour le foyer.' }),
    }),
  },

  top: {
    toFinish: (month: string) => `Pour finir ${month}`,
    perDay: (amount: string) => `Soit ${amount} par jour.`,
    shortfall: (amount: string, month: string): Phrase => ({ strong: `Il manque ${amount}`, after: ` pour finir ${month}.` }),
    noBalanceYet: 'Les chiffres arrivent avec vos premiers virements.',
    onAccount: 'Sur le compte joint',
    wholeMonth: (month: string) => `Pour tout ${month}`,
    awaitingBothTransfers: (month: string) => `Il attend vos deux virements ${of(month)}.`,
    /** À partir du 6, dernière phrase de « Pour finir » : le compte joint n'est plus le sujet. */
    missingBothTransfers: (month: string) => `Il manque vos deux virements ${of(month)}.`,
    missingOtherTransfer: (partner: string) => `Il manque le virement ${of(partner)}.`,
    otherPaidMissingMine: (partner: string) => `${partner} a versé sa part. Il manque la tienne.`,
    /** « Vos 8 charges sont couvertes. » : les charges fixes qui tombent ce mois ; sans aucune, la phrase ne compte pas. */
    chargesCovered: (count: number) =>
      count === 0 ? 'Vos charges sont couvertes.' : isOne(count) ? 'Votre charge est couverte.' : `Vos ${count} charges sont couvertes.`,
    startsOn: (day: string) => `Le budget commence le ${day}`,
    beforeStart: 'D’ici là, je range vos opérations.',
    /** Proposée : sans banque, aucune opération à ranger (§ 3). */
    beforeStartWithoutBank: 'D’ici là, dites-moi vos dépenses pour le foyer.',
    /** « Sur le compte : 379,30 €, dont 80 € gardés pour « Copropriété » et 60 € à décider. » ; `parts` est déjà une liste écrite. */
    balance: (amount: string, parts: string | null) => (parts === null ? `Sur le compte\u202f: ${amount}.` : `Sur le compte\u202f: ${amount}, dont ${parts}.`),
    /**
     * Hors spec : quand il manque de quoi finir le mois, les sommes à garder dépassent ce qui est sur le compte (sans banque, avant
     * les virements, il n'y a que le coussin) ; « dont » dirait qu'elles y sont.
     */
    balanceShort: (amount: string, parts: string) => `Sur le compte\u202f: ${amount}, pas assez pour ${parts}.`,
    keptFor: (amount: string, label: string) => `${amount} gardés pour «\u202f${label}\u202f»`,
    cushion: (amount: string) => `${amount} gardés en coussin`,
    /** La variante de début de mois, qui ne dit pas le solde (proposée). */
    setAside: (parts: string) => `Mis de côté\u202f: ${parts}.`,
    toDecide: (amount: string) => `${amount} à décider`,
    toTake: (amount: string) => `${amount} à reprendre`,
    toDeduct: (amount: string) => `${amount} à déduire`,
    prepaid: (amount: string, month: string) => `${amount} déjà versés pour ${month}`,
    readToday: (time: string) => `Lu à ${time}`,
    readYesterday: (time: string) => `Lu hier, ${time}`,
    readOn: (day: string, time: string) => `Lu le ${day}, ${time}`,
    // « Actualiser » (§ 11.3) : son nom garde l'heure qu'il montre. Les phrases de la ligne sont hors spec.
    refresh: {
      name: (read: string) => `${read}. Actualiser`,
      reading: 'Je lis ta banque…',
      read: 'C’est relu.',
      already: 'Je lis déjà ta banque.',
      waiting: (duration: string) => `Je pourrai relire dans ${duration}.`,
      failed: 'Ta banque n’a rien donné. Tes chiffres restent ceux de la dernière lecture.',
    },
  },

  transfers: {
    heading: 'Les virements',
    mine: 'Ton virement',
    mineOf: (month: string) => `Ton virement ${of(month)}`,
    partnerOf: (partner: string, month: string) => `${partner}, ${month}`,
    forecast: 'prévu',
    toPay: 'À verser',
    announced: 'Annoncé',
    announcedSeenOnPersonal: 'Annoncé, vu sur ton compte perso',
    /** Sans banque, un virement annoncé tient lieu de reçu (§ 3). Proposé. */
    paid: 'Versé',
    received: 'Reçu',
    receivedOn: (day: number) => `Reçu le ${day === 1 ? '1er' : day}`,
    partlyReceived: (received: string, expected: string) => `Reçu ${received} sur ${expected}`,
    late: 'En retard',
    tied: '1 virement reçu, à départager',
    toConfirm: 'À confirmer',
    waitingFor: (partner: string) => `En attente ${of(partner)}`,
    // Proposé : la spec (§ 4, « Gardé pour plus tard ») dit que Popote le dit, sans l'écrire.
    shortfall: (label: string, amount: string, month: string) => `${label}\u202f: il manque ${amount} pour ${month}, ajoutés à vos virements.`,
  },

  posts: {
    heading: 'Les postes',
    /** « 262 / 500 € » : le dépensé sans symbole, le prévu avec. */
    spentOfPlanned: (spent: string, planned: string) => `${spent} / ${planned}`,
    overBy: (amount: string) => `dépassé de ${amount}`,
    /** Ce qui reste du prévu, dit sous un thème de « Mon compte » (§ 8.1). */
    remaining: (amount: string) => `reste ${amount}`,
    fixedPassed: (passed: number, total: number) => `${passed} ${isOne(passed) ? 'passée' : 'passées'} sur ${total}`,
    myAccount: 'Mon compte',
    /** Seul le compte perso de l'autre est branché : la ligne dit le sien. */
    partnerAccount: (name: string) => `Le compte ${of(name)}`,
    myAccountToSort: (count: number) => `${count} à ranger`,
  },

  tile: {
    /** « ensemble » parlait d'un autre au foyer d'une seule personne, que rien ne distingue ici : un texte qui vaut pour les deux. */
    notSet: 'À régler',
    paused: 'En pause',
    bankAccess: 'Banque à renouveler',
    shareToConfirm: 'Ta part à confirmer',
    changeToSee: 'Un changement à voir',
    monthlyReview: (month: string) => `Le point ${of(month)}`,
    transferDue: (amount: string) => `Ton virement\u202f: ${amount}`,
    toSort: (count: number) => `${count} ${isOne(count) ? 'opération' : 'opérations'} à ranger`,
    bankStale: 'Banque pas à jour',
    notStarted: (day: string) => `Commence le ${day}`,
    notStartedSoon: 'Commence bientôt',
    remaining: (amount: string, month: string) => `${amount} pour finir ${month}`,
    shortfall: (amount: string, month: string) => `Il manque ${amount} pour ${month}`,
    monthUnderway: (month: string) => `${capitalized(month)} en cours`,
  },
} as const

const LEFTOVER_CHOICE = { take: 'reprendre', cushion: 'garder en coussin', deduct: 'déduire' } as const

/** « de novembre », « d’octobre », « d’Ana » : l'élision devant une voyelle. */
export function of(word: string): string {
  return /^[aeiouàâäéèêëîïôöùûü]/i.test(word) ? `d’${word}` : `de ${word}`
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}
