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
    /** Ce que Popote dit en ouvrant chaque thème (§ 5.2), par son numéro. */
    themes: {
      1: { strong: 'Le logement.', after: ' Touche ce que vous payez, ou dis-le-moi.' },
      2: { strong: 'Les crédits.' },
      3: { strong: 'La voiture.' },
      4: { strong: 'Manger.', after: ' Courses, restos, à emporter…' },
      5: { strong: 'Les abonnements.', after: ' Téléphone, sport, écrans…' },
      6: { strong: 'Santé et loisirs.', after: ' Mutuelle, sorties, vacances…' },
      7: { strong: 'Enfants, animaux ?' },
    } satisfies Record<number, Phrase>,
    /** Le dernier thème, quand le foyer n'y a rien dit. */
    nothingForKids: { strong: 'Enfants, animaux ?', after: ' Rien chez vous : passe.' },
    themesDone: { strong: '7 thèmes passés.', after: ' Un dernier tour : les oublis.' },
    /** La carte des oublis, rouverte ou reprise (§ 5.3). */
    forgotten: { strong: 'Les oublis fréquents.', after: ' Surtout ce qui tombe une fois par an.' },
    summary: { strong: 'Voilà votre budget.', after: ' Tout est juste ?' },
    noSharedCharge: { strong: 'Aucune charge à deux.', after: ' Sans elle, pas de virement à calculer.' },
    /** « C'est tout bon » : le total à deux, par mois, écrit par `formatAmount`. */
    validated: (perMonth: string): Phrase => ({ strong: `${perMonth} par mois.`, after: ' Reste à voir qui verse quoi.' }),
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
    /** Sa propre place sans prénom : le compte n'en a pas encore. */
    youEarn: 'Tu gagnes',
    you: 'Toi',
    unknown: '?',
    invalid: 'Un montant de 0 à 99 999 €.',
    otherName: 'Et l’autre, son prénom ?',
    otherNameInvalid: 'Un prénom, en lettres : 30 au plus.',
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

  /** Une pastille cochée, telle que la lit un lecteur d'écran : « Électricité 60 €, à deux, cochée ». */
  pill: {
    per: { month: '', quarter: ' par trimestre', year: ' par an' },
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

  /** La ligne ouverte sous les pastilles : le montant, la périodicité, l'échéance, puis à qui. */
  line: {
    amount: 'Combien ?',
    invalid: 'Un montant de 0,01 à 99 999 €.',
    period: 'Tous les combien ?',
    periods: { month: 'Par mois', quarter: 'Par trimestre', year: 'Par an' },
    due: 'Elle tombe quand, la prochaine fois ?',
    /** « Loyer ou crédit » : un loyer reste au logement, un crédit se retrouve aussi dans Crédits. */
    loan: { question: 'Loyer, ou crédit ?', rent: 'Loyer', credit: 'Crédit', missing: 'Loyer, ou crédit, d’abord.' },
    dueMissing: 'Le mois, d’abord.',
    months: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
    whose: 'À qui ?',
    whoseMissing: (name: string) => `C’est à deux, à toi, ou à ${name} ?`,
    shared: 'À deux',
    mine: 'À moi',
    theirs: (name: string) => `À ${name}`,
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
