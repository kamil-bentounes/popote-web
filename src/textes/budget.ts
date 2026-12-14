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
      after: share === null ? ' D’accord ?' : ` Ta part : ${share} par mois. D’accord ?`,
    }),
    planChange: (author: string): Phrase => ({ strong: `${author} propose un changement.` }),
    /** « Sam propose un changement. Électricité : 65 € au lieu de 60 €. À partir de décembre : toi 374 €, Sam 694 €. D’accord ? » (§ 12.1) */
    planChangeDetail: (author: string, changes: readonly string[], month: string, transfers: string | null): Phrase => ({
      strong: `${author} propose un changement.`,
      after: `${changes.map((change) => ` ${change}`).join('')}${transfers === null ? '' : ` À partir ${of(month)} : ${transfers}.`} D’accord ?`,
    }),
    /** Hors spec : « Sam propose un changement. Le reste du mois : « On nous le demande » au lieu de « Le déduire », à partir du prochain point. D’accord ? » */
    leftoverRuleChange: (author: string, rule: string, current: string): Phrase => ({
      strong: `${author} propose un changement.`,
      after: ` Le reste du mois : « ${rule} » au lieu de « ${current} », à partir du prochain point. D’accord ?`,
    }),
    /** Les phrases de `planChangeDetail`, une par changement ; hors spec, sauf celle d'une charge changée. */
    change: {
      you: 'toi',
      charge: (label: string, costs: string) => `${label} : ${costs}.`,
      costs: (after: string, before: string) => `${after} au lieu de ${before}`,
      renamed: (before: string, after: string, costs: string | null) => `${before} devient ${after}${costs === null ? '' : `, ${costs}`}.`,
      chargeOther: (label: string) => `${label} change.`,
      added: (label: string, cost: string | null) => `Nouvelle charge : ${label}${cost === null ? '' : `, ${cost}`}.`,
      removed: (label: string) => `Charge retirée : ${label}.`,
      myIncome: (after: string, before: string | null) => `Ton revenu : ${after}${before === null ? '' : ` au lieu de ${before}`}.`,
      income: (name: string, after: string, before: string | null) => `Revenu ${of(name)} : ${after}${before === null ? '' : ` au lieu de ${before}`}.`,
      shareRule: (after: string, before: string | null) => `Partage : « ${after} »${before === null ? '' : ` au lieu de « ${before} »`}.`,
      shortfall: (amount: string, month: string) => `Verser les ${amount} de plus ${of(month)}.`,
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
      strong: `${author} propose :`,
      after: ` ${LEFTOVER_CHOICE[choice]} les ${amount} ${of(months)}${always ? ', et toujours pareil' : ''}.${shares === null ? '' : ` ${shares}.`} D’accord ?`,
    }),
    monthReview: (month: string): Phrase => ({ strong: `${capitalized(month)} est bouclé !`, after: ' On fait le point ?' }),
    transferPrepared: (month: string, amount: string): Phrase => ({
      strong: `${capitalized(month)} se prépare :`,
      after: ` ton virement est prêt, ${amount} à verser sur le compte joint avant le 1er.`,
    }),
    transferNewMonth: (amount: string): Phrase => ({ strong: 'Nouveau mois :', after: ` verse ${amount} sur le compte joint.` }),
    transferOtherPaid: (me: string | null, amount: string): Phrase => ({
      strong: me === null ? 'Bonjour !' : `Bonjour ${me} !`,
      after: ` À toi : ${amount} à verser.`,
    }),
    transferAnnounced: { strong: 'Merci !', after: ' Je regarde ce soir s’il est arrivé.' },
    transferReceivedOtherPending: (amount: string, partner: string): Phrase => ({
      strong: `${amount} bien reçus.`,
      after: ` ${partner} n’a pas encore versé.`,
    }),
    toSort: (count: number): Phrase => ({ strong: `${count} ${isOne(count) ? 'opération' : 'opérations'}`, after: ' à ranger ce soir.' }),
    bankUnreachable: {
      strong: 'Ta banque ne répond pas.',
      after: ' Tes chiffres datent d’hier soir. Je réessaie cette nuit.',
    },
    allSorted: { strong: 'Tout est rangé.' },
    /** Au retour de « Tout valider » (§ 8) : le gras de « Tout est rangé. » devient une fête. */
    justSorted: 'Tout est rangé !',
    /** Le lien de la bulle vers l'écran « À ranger ». */
    see: 'Voir',
    /** Le bouton sous la bulle du point à faire (§ 10) : il mène à l'écran du point. */
    review: 'Faire le point',
    /** Les réponses à la proposition de l'autre, sous la bulle (§ 10 et § 12.1). */
    accept: 'D’accord',
    refuse: 'Non',
    allSortedRemaining: (amount: string, month: string): Phrase => ({ strong: 'Tout est rangé.', after: ` ${amount} pour finir ${month}.` }),
    allSortedShortfall: (amount: string, month: string): Phrase => ({ strong: 'Tout est rangé.', after: ` Il manque ${amount} pour finir ${month}.` }),
  },

  top: {
    toFinish: (month: string) => `Pour finir ${month}`,
    perDay: (amount: string) => `Soit ${amount} par jour.`,
    shortfall: (amount: string, month: string): Phrase => ({ strong: `Il manque ${amount}`, after: ` pour finir ${month}.` }),
    noBalanceYet: 'Les chiffres arrivent avec vos premiers virements.',
    onAccount: 'Sur le compte joint',
    wholeMonth: (month: string) => `Pour tout ${month}`,
    awaitingBothTransfers: (month: string) => `Il attend vos deux virements ${of(month)}.`,
    missingOtherTransfer: (partner: string) => `Il manque le virement ${of(partner)}.`,
    otherPaidMissingMine: (partner: string) => `${partner} a versé sa part. Il manque la tienne.`,
    /** La spec dit « Vos 8 charges » : B1 ne rend pas ce nombre, la phrase s'en passe. */
    chargesCovered: 'Vos charges sont couvertes.',
    startsOn: (day: string) => `Le budget commence le ${day}`,
    beforeStart: 'D’ici là, je range vos opérations.',
    /** « Sur le compte : 379,30 €, dont 80 € gardés pour « Copropriété » et 60 € à décider. » ; `parts` est déjà une liste écrite. */
    balance: (amount: string, parts: string | null) => (parts === null ? `Sur le compte : ${amount}.` : `Sur le compte : ${amount}, dont ${parts}.`),
    keptFor: (amount: string, label: string) => `${amount} gardés pour « ${label} »`,
    cushion: (amount: string) => `${amount} gardés en coussin`,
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
    received: 'Reçu',
    receivedOn: (day: number) => `Reçu le ${day === 1 ? '1er' : day}`,
    partlyReceived: (received: string, expected: string) => `Reçu ${received} sur ${expected}`,
    late: 'En retard',
    tied: '1 virement reçu, à départager',
    toConfirm: 'À confirmer',
    waitingFor: (partner: string) => `En attente ${of(partner)}`,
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
    myAccountToSort: (count: number) => `${count} à ranger`,
  },

  tile: {
    notSet: 'À régler ensemble',
    paused: 'En pause',
    bankAccess: 'Banque à renouveler',
    shareToConfirm: 'Ta part à confirmer',
    changeToSee: 'Un changement à voir',
    monthlyReview: (month: string) => `Le point ${of(month)}`,
    transferDue: (amount: string) => `Ton virement : ${amount}`,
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
