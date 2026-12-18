// Les phrases de « Brancher le compte joint » (spec du monde Budget, § 11.1) et de ses différences pour un compte perso (§ 11.6), au
// mot près. Les noms de banque, le nombre de caisses, les quatre derniers chiffres et le nombre d'opérations viennent de l'API.
import type { Phrase } from './budget'

type AccountUse = 'joint' | 'personal'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'

const COUNT_WORDS = ['Zéro', 'Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf', 'Dix']
const inWords = (count: number) => COUNT_WORDS[count] ?? String(count)

export const budgetBank = {
  heading: 'Brancher le compte joint',
  backToBudget: 'Retour au budget',
  previousStep: 'Étape d’avant',
  later: 'Plus tard',
  retry: 'Réessayer',

  // Hors spec : le titre et la première question du parcours d'un compte perso (§ 11.6 n'en donne pas).
  personal: {
    heading: 'Brancher un compte perso',
    bubble: { strong: 'Ton compte perso.', after: ' Il est dans quelle banque\u202f?' } satisfies Phrase,
  },

  bank: {
    bubble: { strong: 'Le compte joint.', after: ' Il est dans quelle banque\u202f?' },
    stepTitle: 'Ta banque',
    search: 'Cherche ta banque',
    listName: 'Les banques',
    all: 'Toutes les banques',
    more: 'Plus de banques',
    searching: 'Je cherche…',
    // Hors spec : la recherche sans résultat n'y a pas de phrase.
    none: (query: string) => `Je ne trouve aucune banque pour «\u202f${query}\u202f». Essaie un autre nom.`,
  },

  branch: {
    bubble: { strong: 'Et ta caisse\u202f?', after: ' Celle de ta région.' },
    stepTitle: 'Ta caisse',
    note: (bank: string, count: number) => `${bank} a ${count} ${isOne(count) ? 'caisse' : 'caisses'}. Je retiens la tienne\u202f: tu ne la choisis qu’une fois.`,
    search: 'Ta région, ta ville',
    listName: 'Les caisses',
    none: (query: string) => `Je ne trouve aucune caisse pour «\u202f${query}\u202f». Essaie une autre ville.`,
  },

  // La liste des banques ne répond pas (`503 banque_indisponible`) : hors spec, comme la phrase.
  unavailable: 'La liste des banques ne répond pas. Réessaie dans un moment.',

  // Hors spec : Renouveler et Reprendre (§ 11.2, § 11.4) refont les étapes 3 et 4 sur la banque du consentement remplacé ; Changer
  // de banque (§ 11.2, § 12) refait tout le parcours vers une autre banque. Au retour, le choix du compte garde leur titre et leur geste.
  renewal: {
    renew: {
      heading: 'Renouveler l’accès à la banque',
      connect: 'Renouveler l’accès',
      gone: { strong: 'Il n’y a plus d’accès à renouveler.', after: ' Il a changé entre-temps.' } satisfies Phrase,
    },
    take_over: {
      heading: 'Reprendre le compte joint',
      connect: 'Reprendre le compte joint',
      gone: { strong: 'Il n’y a plus d’accès à reprendre.', after: ' Il a changé entre-temps.' } satisfies Phrase,
    },
    change_bank: {
      heading: 'Changer de banque',
      bubble: { strong: 'La nouvelle banque.', after: ' Le compte joint est dans laquelle\u202f?' } satisfies Phrase,
      connect: 'Brancher le compte joint',
      gone: { strong: 'Il n’y a plus d’accès à remplacer.', after: ' Il a changé entre-temps.' } satisfies Phrase,
    },
    backToSettings: 'Retour aux réglages',
  },

  promises: {
    bubble: { before: 'Je t’envoie chez ta banque\u202f: ', strong: 'c’est elle qui te demande ton accord.' } satisfies Phrase,
    stepTitle: 'Avant de partir',
    // Le solde d'un compte perso n'est ni demandé ni gardé (§ 11.6) : sa promesse le dit.
    items: (use: AccountUse): Phrase[] => [
      { strong: 'Je lis, c’est tout.', after: ' Je ne peux rien payer, rien virer.' },
      { strong: 'Matin et soir.', after: ' Et quand tu touches «\u202fActualiser\u202f». Jamais plus de 4 fois par jour sans toi.' },
      use === 'joint' ? { strong: 'Date, montant, libellé,', after: ' et le solde du compte. Rien d’autre.' } : { strong: 'Date, montant, libellé.', after: ' Rien d’autre.' },
      { strong: 'Tous les 180 jours', after: ', ta banque te redemande ton accord.' },
    ],
    go: 'Aller chez ma banque',
    // Hors spec : l'API a rendu une adresse qui n'est pas en `https` (ou rien d'exploitable). L'écran n'y va pas.
    unsafe: 'L’adresse de ta banque n’est pas sûre\u202f: je ne t’y envoie pas. Réessaie plus tard.',
  },

  accounts: {
    bubble: (count: number): Phrase =>
      count === 1 ? { strong: 'Un compte\u202f!', after: ' C’est lui que je regarde\u202f?' } : { strong: `${inWords(count)} comptes\u202f!`, after: ' Lequel je regarde\u202f?' },
    stepTitle: 'Le compte joint',
    endsWith: (last4: string) => `Finit par ${last4}`,
    connect: 'Brancher le compte joint',
    confirm: (partner: string): Phrase => ({ strong: `${partner} verra toutes les opérations de ce compte.`, after: ' C’est bien votre compte joint\u202f?' }),
    yes: 'Oui, c’est lui',
    no: 'Non',
  },

  // Un compte perso : un ou plusieurs à cocher (§ 11.6). La confirmation d'un seul est celle de la spec ; hors spec, le titre de
  // l'étape, le bouton, et le pluriel de la bulle et de la confirmation.
  personalAccounts: {
    bubble: (count: number): Phrase =>
      count === 1 ? { strong: 'Un compte\u202f!', after: ' C’est lui que je regarde\u202f?' } : { strong: `${inWords(count)} comptes\u202f!`, after: ' Lesquels je regarde\u202f?' },
    stepTitle: 'Tes comptes perso',
    connect: (count: number) => (count > 1 ? 'Brancher ces comptes perso' : 'Brancher ce compte perso'),
    confirm: (partner: string, count: number): Phrase =>
      count > 1
        ? { strong: `${partner} verra les opérations de ces comptes.`, after: ' Ce sont bien tes comptes perso\u202f?' }
        : { strong: `${partner} verra les opérations de ce compte.`, after: ' C’est bien ton compte perso\u202f?' },
    yes: (count: number) => (count > 1 ? 'Oui, ce sont eux' : 'Oui, c’est lui'),
  },

  // Les trois issues de l'écriture du choix (états communs, § 18).
  write: {
    waiting: 'En attente.',
    checking: 'Je vérifie…',
    unsure: 'Pas sûr que ce soit noté.',
    check: 'Vérifier',
    notSaved: 'Pas noté.',
    // Le compte a changé entre-temps (`409`) : l'écran relit la liste.
    stale: 'La liste a changé\u202f: je l’ai relue.',
  },

  reading: {
    stepTitle: 'La première lecture',
    // Hors spec : le titre de l'étape après un renouvellement, où les opérations sont déjà là (§ 11.4).
    renewedStepTitle: 'L’accès renouvelé',
    // Hors spec pour un compte perso : ses 90 jours sont les siens (§ 8.1).
    progress: (use: AccountUse) => (use === 'joint' ? 'Je lis vos 90 derniers jours…' : 'Je lis tes 90 derniers jours…'),
    bubble: { strong: 'C’est branché\u202f!', after: ' Je lis ce que ta banque me donne.' } satisfies Phrase,
    read: (count: number) => `${count} ${isOne(count) ? 'opération lue' : 'opérations lues'}`,
    done: (count: number): Phrase => ({ strong: `${count} ${isOne(count) ? 'opération.' : 'opérations.'}`, after: ` Je ${isOne(count) ? 'la range' : 'les range'} ce soir, et tu valides.` }),
    // Hors spec : la lecture n'a rien rendu de neuf ; il n'y a rien à ranger ni à valider.
    nothingNew: { strong: 'C’est branché\u202f!', after: ' Rien de neuf à ranger.' } satisfies Phrase,
    // Hors spec : la première lecture n'a pas abouti (banque injoignable, limite, accès perdu).
    failed: { strong: 'C’est branché.', after: ' Ta banque ne m’a encore rien donné\u202f: je relis ce soir.' } satisfies Phrase,
    // Hors spec : la lecture a été lancée ailleurs, ou avant un rechargement ; l'écran n'en connaît pas le nombre.
    connected: { strong: 'C’est branché\u202f!', after: ' Je range ce soir, et tu valides.' } satisfies Phrase,
    // Hors spec : la ligne sous la bulle quand l'écran ne connaît pas le nombre d'opérations lues.
    connectedLine: (use: AccountUse) => (use === 'joint' ? 'Ton compte joint est branché.' : 'Ton compte perso est branché.'),
    renewed: (until: string): Phrase => ({ strong: 'C’est reparti\u202f!', after: ` Jusqu’au ${until}.` }),
    seeBudget: 'Voir mon budget',
  },

  failures: {
    refused: { strong: 'Tu as dit non à ta banque.', after: ' Rien n’est branché.' } satisfies Phrase,
    // Hors spec : demande périmée, rejouée, d'une autre personne ou d'un ancien foyer (`404`, `410`) : l'API ne dit pas lequel.
    lost: { strong: 'Le délai est dépassé.', after: ' Rien n’est branché.' } satisfies Phrase,
    // Hors spec : aucun compte à proposer. L'API ne repropose pas un compte déjà branché au foyer : c'est presque toujours ce cas-là.
    noAccounts: { strong: 'Rien de neuf à brancher.', after: ' Les comptes que ta banque m’a donnés sont déjà branchés.' } satisfies Phrase,
  },
} as const
