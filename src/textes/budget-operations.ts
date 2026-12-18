// Les phrases de l'écran « À ranger » (spec du monde Budget, § 8), au mot près. Les montants et les jours arrivent déjà écrits
// (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien.
import type { Phrase } from './budget'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'

/** « de Sam », « d’Ana » : l'élision devant une voyelle. */
const of = (word: string) => (/^[aeiouàâäéèêëîïôöùûü]/i.test(word) ? `d’${word}` : `de ${word}`)

export const operations = {
  heading: 'À ranger',
  backToBudget: 'Retour au budget',
  /** Le nombre se voit seul dans sa pastille ; le mot se dit au lecteur d'écran. */
  countUnit: (count: number) => (isOne(count) ? 'opération' : 'opérations'),
  /** Ce que dit la bulle avant la réponse (comme « Je lis le budget… »). */
  loading: 'Je lis les opérations…',
  listHeading: 'Les opérations à ranger',
  /** Le compte perso (§ 8.1), sous le joint : seul son titulaire le voit. */
  myAccount: 'Mon compte',
  myAccountList: 'Mon compte\u202f: les opérations à ranger',

  bubble: {
    look: { before: 'Regarde si j’ai bon. Touche une étiquette pour la corriger.', strong: '' } satisfies Phrase,
    /**
     * La règle se nomme par le libellé qu'elle reconnaît, comme dans les réglages (« « burger express », c'est fast-food ») ; ce qu'elle
     * range se dit par `rule`.
     */
    understood: (pattern: string, what: string): Phrase => ({ strong: 'Compris.', after: ` «\u202f${pattern}\u202f», ${what}\u202f: je m’en souviens.` }),
    /** Le libellé de la banque, tel quel : l'API ne nomme pas le tiers. */
    question: (bankLabel: string): Phrase => ({ before: `«\u202f${bankLabel}\u202f»\u202f: je ne devine pas. `, strong: 'C’était pour quoi\u202f?' }),
    /** La question entière, et ses réponses, sont sous l'opération (§ 9). */
    paidTwice: (bankLabel: string): Phrase => ({ before: `«\u202f${bankLabel}\u202f»\u202f: `, strong: 'payée deux fois\u202f?' }),
    ready: { strong: 'Tout a son étiquette.', after: ' Tu valides\u202f?' } satisfies Phrase,
    /** Plus rien à ranger : la phrase de l'écran Budget (§ 6). */
    nothing: { strong: 'Tout est rangé.' } satisfies Phrase,
    /** Hors spec : rien ne peut arriver à ranger tant que le compte joint n'est pas branché. */
    jointNotConnected: { strong: 'Rien à ranger\u202f:', after: ' le compte joint n’est pas branché.' } satisfies Phrase,
  },
  connectJoint: 'Brancher le compte joint',

  /** Ce qu'une règle retenue range, dans la phrase de la bulle : chaque sorte d'étiquette a sa tournure. */
  rule: {
    charge: (name: string) => `c’est ${name}`,
    transferOf: (name: string) => `c’est le virement ${of(name)}`,
    transfer: 'c’est un virement reçu',
    advanceRefund: 'c’est un remboursement d’avance',
    leftoverTake: 'c’est une reprise du reste',
    notShared: 'ce n’est pas une dépense à deux',
    transferToJoint: 'c’est un virement vers le compte joint',
    unplanned: 'ce n’est pas prévu',
    forHousehold: 'c’est pour le foyer',
    other: 'c’est à ranger dans «\u202fAutre\u202f»',
  },

  label: {
    estimated: 'estimé',
    fixedCharge: 'charge du mois',
    unknown: 'À toi de dire',
    /** Une opération pas encore rangée du compte perso de l'autre : seul son titulaire la range (§ 8.1). */
    unknownFor: (name: string) => `À ${name} de dire`,
    transferOf: (name: string) => `Le virement ${of(name)}`,
    advanceRefund: 'Remboursement d’avance',
    leftoverTake: 'Reprise du reste',
    notShared: 'Pas une dépense à deux',
    /** Le virement d'un compte perso vers le joint (§ 7), dit tel quel sous les deux onglets de « Mon compte ». */
    transferToJoint: 'Virement vers le compte joint',
    unplanned: 'Pas prévu',
    /** Une dépense du perso rangée par le bloc d'avance de « C'était pour le foyer ? » (§ 8.1). */
    forHousehold: 'Pour le foyer',
    other: 'Autre',
    /** Le nom d'un poste ou d'une charge manque (une charge retirée depuis) : l'étiquette se dit quand même. */
    unnamed: 'Sans nom',
  },

  /** Un crédit est dit « reçu » au lecteur d'écran (§ 8) ; le « + » ne s'entend pas. */
  received: (amount: string) => `reçu\u202f: ${amount}`,
  validated: 'validée',
  choices: 'Les étiquettes possibles',
  choicesLoading: 'Je cherche les étiquettes…',
  choicesFailed: 'Je n’arrive pas à lire les étiquettes.',
  pendingAtBank: (count: number) =>
    isOne(count)
      ? 'Une autre opération est en attente chez ta banque\u202f: je te la montre quand elle est passée.'
      : `${count} autres opérations sont en attente chez ta banque\u202f: je te les montre quand elles sont passées.`,
  stillToSay: (count: number) => `Encore ${count} à dire`,
  validateAll: 'Tout valider',
  latestHeading: 'Les dernières opérations',
  noOperation: 'Aucune opération ce mois-ci.',
  /** Les colonnes des dernières opérations en tableau, sur PC (§ 14). */
  table: { holder: 'Titulaire', day: 'Jour', bankLabel: 'Libellé', label: 'Étiquette', amount: 'Montant' },

  /** Les trois cas d'une écriture (§ 18), jamais confondus. */
  write: {
    pending: 'En attente.',
    checking: 'Je vérifie…',
    uncertain: 'Pas sûr que ce soit noté.',
    verify: 'Vérifier',
    refused: 'Pas noté.',
    retry: 'Réessayer',
    /** L'opération rangée autrement entre la lecture et l'écriture (`412`) : le choix déjà noté reste, rien ne l'écrase. */
    taken: (label: string) => `Elle vient d’être rangée en ${label}.`,
    takenByMe: (label: string) => `Tu l’as déjà rangée en ${label}.`,
    /** Validée entre-temps (`412`) : elle a quitté la liste à ranger pour « Les dernières opérations », où sa ligne le dit. */
    validated: (label: string) => `Elle vient d’être validée en ${label}.`,
    validatedBy: (name: string, label: string) => `${name} l’a déjà validée en ${label}.`,
    validatedByMe: (label: string) => `Tu l’as déjà validée en ${label}.`,
  },
  /** Une étiquette dans « ranger en … » : un poste par son nom, les autres entre guillemets. */
  labelAfterIn: (label: string) => `«\u202f${label}\u202f»`,
  /** Sur l'écran Budget et dans « Mon compte », une étiquette mène à son opération dans « À ranger ». */
  correctHint: 'Touche une étiquette pour la corriger.',

  /**
   * « Je l'ajoute à tes charges ? » (§ 8.1) : le nom vient du catalogue, jamais du libellé de la banque ; une enseigne inconnue se
   * dit par son montant seul, et son nom reste à écrire. Le récapitulatif nomme la charge, son montant, sa périodicité, son thème
   * et « à moi ».
   */
  suggestion: {
    ask: (name: string | null, amount: string): Phrase => ({ strong: name === null ? `${amount}.` : `${name}, ${amount}.`, after: ' Je l’ajoute à tes charges\u202f?' }),
    name: 'Nom',
    unnamed: 'À nommer',
    amount: 'Montant',
    period: 'Tous les combien',
    theme: 'Thème',
    noTheme: 'À choisir',
    owner: 'À qui',
    mine: 'À moi',
    validate: 'Valider',
    modify: 'Modifier',
    dismiss: 'Non, juste cette fois',
    nameField: 'Son nom',
    nameMissing: 'Un nom, d’abord.',
    themeField: 'Quel thème\u202f?',
    themeMissing: 'Le thème, d’abord.',
    /** La charge « à moi » du même nom, d'un autre montant, que l'API rend : on change l'un ou l'autre. */
    exists: (name: string, amount: string, period: string) => `Tu as déjà «\u202f${name}\u202f», à ${amount} ${period}. Change le nom ou le montant.`,
    /** Dit par la bulle : la charge range cette opération et les suivantes du même libellé. */
    added: (name: string): Phrase => ({ strong: 'C’est ajouté.', after: ` «\u202f${name}\u202f» est dans tes charges\u202f: les prochaines du même libellé s’y rangeront.` }),
  },

  /** « C'était pour le foyer ? » (§ 8.1), posée au seul titulaire d'un débit de son compte perso qui ressemble à une dépense du foyer. */
  forHousehold: {
    /** Le choix de l'étiquette qui ouvre le même bloc d'avance, que Popote ait posé la question ou non (§ 8.1). */
    choice: 'C’était pour le foyer',
    ask: (amount: string): Phrase => ({ strong: `${amount}.`, after: ' C’était pour le foyer\u202f?' }),
    yes: 'Oui, pour le foyer',
    no: 'Non, c’est perso',
    /** « Oui » : le récapitulatif de l'avance (§ 9). La charge est celle que le libellé évoque ou celle choisie, sinon « Pour le foyer ». */
    draft: (charge: string | null, amount: string): Phrase => ({
      before: `${charge ?? 'Pour le foyer'}, ${amount}. Payé par toi, de ton compte perso. `,
      strong: `Le compte joint te doit ${amount}.`,
    }),
    validate: 'Valider',
    modify: 'Modifier',
    chargeField: 'Pour quelle charge\u202f?',
    chargeMissing: 'La charge, d’abord.',
    /** Une partie seulement de l'opération peut être pour le foyer (proposé). */
    amountField: 'Pour le foyer, combien\u202f?',
    amountInvalid: (most: string) => `Un montant de 0,01 à ${most}.`,
    /** Une opération déjà « pour le foyer » rangée autrement : l'API annule l'avance qu'elle avait notée. */
    relabelCancelsAdvance: 'Ranger autrement annule son avance\u202f: le poste et ton prochain virement reviennent comme avant.',
  },

  /** « C'est ton virement vers le compte joint ? » (§ 7) : un débit du perso du montant du virement, sans crédit qui le confirme. */
  transferToJoint: {
    ask: (amount: string): Phrase => ({ strong: `Un débit de ${amount} est parti de ton compte perso.`, after: ' C’est ton virement vers le compte joint\u202f?' }),
    yes: 'Oui, c’est lui',
    no: 'Non',
  },
} as const
