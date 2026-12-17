// Les phrases de la mise en place du budget (spec du monde Budget, § 5 et § 18), au mot près. Les montants arrivent déjà écrits
// (`src/budget/amount.ts`) : ce catalogue ne formate rien.
import type { Phrase } from './budget'

export const budgetSetup = {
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
    incomes: { strong: 'On pose le budget\u202f?', after: ' Dis-moi vos revenus nets, à tous les deux.' },
    noted: { strong: 'Noté\u202f!', after: ' Les charges, maintenant\u202f: un thème à la fois.' },
    /** Ce que Popote dit en ouvrant chaque thème (§ 5.2), par son numéro. */
    themes: {
      1: { strong: 'Le logement.', after: ' Touche ce que vous payez, ou dis-le-moi.' },
      2: { strong: 'Les crédits.' },
      3: { strong: 'La voiture.' },
      4: { strong: 'Manger.', after: ' Courses, restos, à emporter…' },
      5: { strong: 'Les abonnements.', after: ' Téléphone, sport, écrans…' },
      6: { strong: 'Santé et loisirs.', after: ' Mutuelle, sorties, vacances…' },
      7: { strong: 'Enfants, animaux\u202f?' },
    } satisfies Record<number, Phrase>,
    /** Le dernier thème, quand le foyer n'y a rien dit. */
    nothingForKids: { strong: 'Enfants, animaux\u202f?', after: ' Rien chez vous\u202f: passe.' },
    /**
     * Un thème qu'on vient de finir, quand il a une charge qui ne tombe pas chaque mois (§ 5.2) : les charges notées, puis ce que
     * pèse par mois chacune de celles-là, que l'API a converti.
     */
    themeNoted: (count: number, converted: readonly { label: string; perMonth: string }[]): Phrase => ({
      strong: count === 1 ? '1 de notée.' : `${count} de notées.`,
      after: converted.map(({ label, perMonth }) => ` ${label}\u202f: je compte ${perMonth} par mois.`).join(''),
    }),
    themesDone: { strong: '7 thèmes passés.', after: ' Un dernier tour\u202f: les oublis.' },
    /** La carte des oublis, rouverte ou reprise (§ 5.3). */
    forgotten: { strong: 'Les oublis fréquents.', after: ' Surtout ce qui tombe une fois par an.' },
    /**
     * Un oubli qui ne tombe pas chaque mois, qu'on vient de poser (§ 5.3) : « mis de côté » ne se dit que d'une charge à deux. Sans
     * le « pour elle » de la spec, qui ne s'accorde qu'avec une charge au féminin (« Impôts », « Cadeaux » ne le sont pas).
     */
    forgottenNoted: (perMonth: string, shared: boolean): Phrase => ({ strong: `${perMonth} par mois`, after: ` ${shared ? 'mis de côté' : 'à prévoir'}. Autre chose\u202f?` }),
    summary: { strong: 'Voilà votre budget.', after: ' Tout est juste\u202f?' },
    noSharedCharge: { strong: 'Aucune charge à deux.', after: ' Sans elle, pas de virement à calculer.' },
    /** « C'est tout bon » : le total à deux, par mois, écrit par `formatAmount`. */
    validated: (perMonth: string): Phrase => ({ strong: `${perMonth} par mois.`, after: ' Reste à voir qui verse quoi.' }),
    /** Le partage (§ 5.4), avant tout choix : « Selon les revenus » est proposé. */
    share: { strong: 'Qui verse combien\u202f?', after: ' Je propose selon vos revenus.' },
    // Proposée : deux revenus à 0, aucune règle n'est choisie d'avance.
    shareUnproposed: { strong: 'Qui verse combien\u202f?', after: ' Choisis comment partager.' },
    /** « Selon les revenus » : l'effort de chacun, en pour cent de ce qu'il gagne. */
    sameEffort: (percent: number): Phrase => ({ strong: 'Le même effort.', after: ` Chacun verse ${percent}\u202f% de ce qu’il gagne.` }),
    /**
     * « Moitié-moitié » : la part de chacun, puis ce qu'elle pèse, le plus lourd d'abord ; une personne sans revenu n'a pas d'effort
     * à dire.
     */
    halfEach: (amount: string, effort: string): Phrase => ({ strong: `${amount} chacun.`, after: effort }),
    halfEffort: {
      mine: (percent: number, other: string, theirs: number | null) => ` Tu y laisserais ${percent}\u202f% de ton salaire${theirs === null ? '' : `, ${other} ${theirs}\u202f%`}.`,
      theirs: (other: string, percent: number, mine: number | null) => ` ${other} y laisserait ${percent}\u202f% de son salaire${mine === null ? '' : `, toi ${mine}\u202f%`}.`,
    },
    custom: { strong: 'À vous de voir.', after: ' Dis-moi les deux parts.' },
    // Proposées : « Autre » qui fait verser plus que son salaire à quelqu'un (plus de 100 %) ; Popote le dit sans l'interdire.
    overSalary: {
      mine: (percent: number): Phrase => ({ strong: 'Plus que ton salaire.', after: ` Tu y laisserais ${percent}\u202f%. C’est voulu\u202f?` }),
      theirs: (other: string, percent: number): Phrase => ({ strong: `Plus que le salaire de ${other}.`, after: ` ${other} y laisserait ${percent}\u202f%. C’est voulu\u202f?` }),
      both: (mine: number, other: string, theirs: number): Phrase => ({ strong: 'Plus que vos deux salaires.', after: ` Toi ${mine}\u202f%, ${other} ${theirs}\u202f%. C’est voulu\u202f?` }),
    },
    // Proposées : « Selon les revenus » quand un revenu vaut 0 (§ 5.4, « Popote le dit avant de valider »).
    allOnMe: (other: string): Phrase => ({ strong: 'Tout sur toi.', after: ` Sans revenu, ${other} ne verse rien.` }),
    allOnOther: (other: string): Phrase => ({ strong: `Tout sur ${other}.`, after: ' Sans revenu, tu ne verses rien.' }),
    /** « C'est bon » : le budget est posé, et chacun sait ce qu'il verse (les parts, une fois lues). */
    settled: (parts: { mine: string; other: string; theirs: string } | null): Phrase =>
      parts === null ? { strong: 'C’est réglé\u202f!' } : { strong: 'C’est réglé\u202f!', after: ` Chaque mois\u202f: toi ${parts.mine}, ${parts.other} ${parts.theirs}.` },
    /** Une écriture refusée parce que le brouillon a changé ailleurs (§ 5, « À deux en même temps »). */
    changedBy: (name: string): Phrase => ({ strong: `${name} vient de changer le budget.`, after: ' Je te montre.' }),
    /** Un thème qui montre une charge déjà dite ailleurs (§ 5.2) : Popote dit qu'elle l'a, sous le nom du thème. */
    already: {
      home_loan: { 2: 'Celui du logement, je l’ai déjà.', other: 'Le crédit du logement, je l’ai déjà.' },
      car_loan: 'Le crédit auto, je l’ai déjà.',
      other: (label: string) => `${label}, je l’ai déjà.`,
    },
  },

  incomes: {
    name: 'Les revenus',
    earns: (name: string) => `${name} gagne`,
    /** Proposé : sous le revenu de l'autre que l'API ne laisse pas dire (seul l'auteur du brouillon le dit, tant que l'autre ne l'a pas confirmé). */
    theirsToSay: (name: string) => `C’est à ${name} de le dire.`,
    /** Sa propre place sans prénom : le compte n'en a pas encore. */
    youEarn: 'Tu gagnes',
    you: 'Toi',
    unknown: '?',
    invalid: 'Un montant en euros entiers, de 0 à 99 999 €.',
    otherName: 'Et l’autre, son prénom\u202f?',
    otherNameInvalid: 'Un prénom, en lettres\u202f: 30 au plus.',
  },

  /** La rangée des sept thèmes (§ 5.2) : le nom de chacun vient du catalogue de l'API. */
  themes: {
    name: 'Les thèmes',
    done: 'fait',
    current: 'en cours',
  },

  /** La carte d'un thème et son bouton, qui passe au suivant. */
  card: {
    nothingHere: 'Rien ici',
    thatsAll: 'C’est tout',
    /** Rien de coché ici, mais une charge déjà dite ailleurs s'y montre. */
    nothingElse: 'Rien d’autre',
    loading: 'Je lis les thèmes…',
  },

  /** Une pastille cochée, telle que la lit un lecteur d'écran : « Électricité 60 €, à deux, cochée », son montant par mois. */
  pill: {
    shared: 'à deux',
    mine: 'à toi',
    theirs: (name: string) => `à ${name}`,
    checked: (whose: string) => `, ${whose}, cochée`,
    /** En pointillés : la même charge, dite dans un autre thème (ou parmi les oublis), comptée une fois. */
    elsewhere: (whose: string, theme: string | null) => (theme === null ? `, ${whose}, déjà dite` : `, ${whose}, déjà dite dans ${theme}`),
  },

  /** La carte des oublis (§ 5.3) : son bouton dit « Rien de tout ça », puis « C'est tout » (`card.thatsAll`). */
  forgotten: {
    heading: 'On oublie souvent',
    nothing: 'Rien de tout ça',
  },

  /** Le récapitulatif en ticket (§ 5.3) : les charges à deux, puis une ligne par personne qui a des charges à elle. */
  summary: {
    shared: 'À deux',
    per: { month: 'par mois', quarter: 'par trimestre', year: 'par an' },
    people: 'Les charges de chacun',
    mine: 'À toi',
    theirs: (name: string) => `À ${name}`,
    // Proposée : la spec dit « le nombre de charges » sans l'écrire.
    count: (count: number) => (count === 1 ? '1 charge' : `${count} charges`),
    allGood: 'C’est tout bon',
    change: 'Modifier',
    stamp: 'Validé',
  },

  /** Le partage (§ 5.4) : la règle, la barre, ce que chacun verse et la somme, que l'API calcule. */
  share: {
    // Proposés : le nom de la carte et de la question, que l'écran ne montre pas (Popote les dit).
    heading: 'Le partage',
    rules: { name: 'Comment partager\u202f?', income: 'Selon les revenus', half: 'Moitié-moitié', custom: 'Autre' },
    parts: 'Les parts',
    pays: (name: string) => `${name} verse`,
    // Proposée : sa propre place sans prénom.
    youPay: 'Tu verses',
    effort: (percent: number) => `${percent}\u202f% de son salaire`,
    // Proposées : une part sans revenu, une part que l'autre n'a pas encore acceptée (§ 12.1).
    noIncome: 'sans revenu',
    toConfirm: 'à confirmer',
    /** La somme des deux parts, sur le compte joint, et le nombre de charges à deux. */
    sum: (amount: string, count: number) => `= ${amount} par mois sur le compte joint, pour ${count === 1 ? 'votre charge' : `vos ${count} charges`}.`,
    calculating: 'Je calcule…',
    // Proposées : les deux curseurs d'« Autre », le calcul en panne, la pose refusée faute d'un budget complet, la suite.
    mine: 'Ta part',
    theirs: (name: string) => `La part de ${name}`,
    percent: (percent: number) => `${percent}\u202f%`,
    failed: 'Je n’arrive pas à calculer les parts.',
    retry: 'Réessayer',
    confirm: 'C’est bon',
    incomplete: 'Il manque quelque chose au budget\u202f: reviens sur les revenus ou les charges.',
    seeBudget: 'Voir le budget',
    // L'étape Banque après la pose (§ 5.5) ; son titre, proposé, que l'écran ne montre pas : le focus s'y pose après « C'est bon ».
    bankHeading: 'La banque',
    connectBank: 'Brancher le compte joint',
    later: 'Plus tard',
  },

  /** La ligne ouverte sous les pastilles : le montant, la périodicité, l'échéance, puis à qui. */
  line: {
    amount: 'Combien\u202f?',
    invalid: 'Un montant de 0,01 à 99 999 €.',
    /** « 78.40 » : le point n'est pas lu (« 2.600 » se lirait de deux façons), la virgule l'est. */
    decimalComma: (fixed: string) => `Écris les centimes après une virgule\u202f: ${fixed}.`,
    twoDecimals: 'Deux chiffres après la virgule, au plus.',
    period: 'Tous les combien\u202f?',
    periods: { month: 'Par mois', quarter: 'Par trimestre', year: 'Par an' },
    due: 'Elle tombe quand, la prochaine fois\u202f?',
    /** « Loyer ou crédit » : un loyer reste au logement, un crédit se retrouve aussi dans Crédits. */
    loan: { question: 'Loyer, ou crédit\u202f?', rent: 'Loyer', credit: 'Crédit', missing: 'Loyer, ou crédit, d’abord.' },
    dueMissing: 'Le mois, d’abord.',
    months: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
    whose: 'À qui\u202f?',
    whoseMissing: (name: string) => `C’est à deux, à toi, ou à ${name}\u202f?`,
    shared: 'À deux',
    mine: 'À moi',
    theirs: (name: string) => `À ${name}`,
    /** Rouverte, la charge de l'autre : « À moi » ne la double pas, il la lui reprend. */
    takesBack: (name: string) => `C’est celle de ${name} : « À moi » la lui reprend.`,
    /** Une charge de la même pastille, pour qui n'en a pas encore : une Essence chacun. */
    another: 'En ajouter une autre',
    remove: 'Retirer',
  },

  /** Les deux compteurs sous la carte, rendus par l'API. */
  totals: {
    name: 'Les compteurs',
    shared: 'À deux, par mois',
    mine: 'À toi, par mois',
    stale: 'Pas à jour.',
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
