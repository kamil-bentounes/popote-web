import type { Phrase } from './budget'
import { applianceName, capitalized, listed } from './plan'

const quoted = (title: string) => `«\u00a0${title}\u00a0»`
const quotedList = (titles: readonly string[]) => listed(titles.map(quoted))
/** Proposé pour un autre que soi : « Rien pour Léa pour l'instant. » */
const nothingFor = (who: string) => `Rien pour ${who} pour l’instant.`
const NOTHING = nothingFor('toi')

/** L'écran de cuisine (spec du monde Cuisiner, § 11.1). */
export const kitchen = {
  /** L'anneau : ce qui se voit, et ce qu'entend un lecteur d'écran (proposé). */
  progress: {
    shown: (done: number, total: number) => `${done} / ${total}`,
    said: (done: number, total: number) => `${done} ${done > 1 ? 'étapes faites' : 'étape faite'} sur ${total}`,
  },
  finish: (time: string) => `Fin vers ${time}`,
  /** Ce que fait l'autre : « Léa : rince le riz ». Proposé : quand il n'a pas de carte. */
  other: (name: string, gesture: string) => `${name} : ${gesture}`,
  otherWaiting: (name: string) => `${name} : rien pour l’instant`,
  /** Un autre cuisinier, dans la cuisine rouverte sans réseau : aucun prénom n'est gardé sur l'appareil (§ 19). */
  otherCook: 'L’autre cuisinier',

  yours: 'À toi',
  /** Proposé : la carte d'un autre cuisinier, sur cet écran. */
  theirs: (name: string) => `À ${name}`,
  /** L'appareil et sa température : « Four · 180 °C ». */
  appliance: (name: string, temperature: string | null) => (temperature === null ? name : `${name} · ${temperature}`),
  duration: (duration: string) => `≈ ${duration}`,
  /** Proposé : une étape de recette sans texte (la recette n'en écrit pas). */
  untitledStep: 'Une étape sans texte',
  /** La région `status` : ce qu'un lecteur d'écran entend quand la carte change. */
  announced: (owner: string, gesture: string) => `${owner} : ${gesture}`,

  /** Le dos de la carte (proposé : le nom du bouton et ses titres) ; une carte d'un autre se nomme par lui. */
  flip: (name: string | null) => (name === null ? 'Retourner la carte' : `Retourner la carte de ${name}`),
  ingredientsOf: (title: string) => `Les ingrédients de ${quoted(title)}`,
  ingredientsLoading: 'Je cherche les ingrédients…',
  ingredientsFailed: 'Les ingrédients ne se lisent pas pour l’instant.',

  nothing: NOTHING,
  nothingFor,
  /** Sans réseau, plus aucune carte donnée d'avance (§ 19). */
  noCardOffline: { strong: 'Pas d’autre carte sans réseau.', after: ' Garde l’écran allumé.' } satisfies Phrase,
  /** Un geste en file, sous la carte de son cuisinier (§ 19). */
  queued: 'En attente.',
  /** Ce que la prochaine étape attend encore (proposé : la spec dit « Le curry mijote encore 6 min. », un verbe que l'API ne donne pas). */
  waiting: {
    timer: (title: string, minutes: string): Phrase => ({ strong: NOTHING, after: ` Encore ${minutes} pour ${quoted(title)}.` }),
    ringing: (title: string): Phrase => ({ strong: NOTHING, after: ` Le minuteur de ${quoted(title)} sonne.` }),
    cook: (name: string): Phrase => ({ strong: NOTHING, after: ` ${name} s’en occupe.` }),
    alone: { strong: NOTHING } satisfies Phrase,
  },

  meanwhile: 'Pendant ce temps',
  noTimer: 'Les minuteurs s’affichent ici',
  /** Proposé : un minuteur à la demande, sans appareil. */
  timerWithoutAppliance: 'Minuteur',
  timerName: (where: string, titles: readonly string[]) => [where, ...(titles.length > 0 ? [titles.join(' + ')] : [])].join(' · '),
  ringing: 'sonne',

  /** « … » et le mode d'un seul écran pour deux. Proposé : le nom du bouton, le titre de la feuille et le retour. */
  more: 'Plus d’actions',
  actions: 'En cuisine',
  share: 'On partage cet écran',
  unshare: 'Chacun son téléphone',

  /** Les gestes (§ 11.2). Sur un écran à plusieurs cartes, un lecteur d'écran entend pour qui (proposé : « , pour Tom »). */
  done: 'Fait',
  undo: 'Annuler',
  forCook: (name: string) => `, pour ${name}`,
  undoLast: 'Annuler le dernier Fait',
  help: (name: string) => `Aider ${name}`,
  skip: 'Passer',
  trouble: 'Un souci',
  failed: 'C’est raté',
  failedQuestion: { strong: 'Raté ?', after: ' Je la refais, ou on laisse tomber cette recette ?' } satisfies Phrase,
  redo: 'Je la refais',
  drop: 'On laisse tomber',
  /** Dans « … » (§ 11.4) : un autre cuisinier qui s'en va, un appareil qui n'est plus là. */
  leaves: (name: string) => `${name} s’en va`,
  taken: (code: string) => {
    const { the, plural } = applianceName(code)
    return `${capitalized(the)} ${plural ? 'sont prises' : 'est pris'}`
  },

  /** La bulle de Popote, région `status` (proposé : son nom). */
  popote: 'Popote',
  notices: {
    stale: { strong: 'Le plan a changé.', after: ' Regarde ta nouvelle carte.' } satisfies Phrase,
    taken: (name: string): Phrase => ({ strong: `${name} l’a déjà prise.` }),
    /** Proposé : l'étape n'est plus dans ce que l'écran voit des autres. */
    takenUnknown: { strong: 'Elle est déjà prise.' } satisfies Phrase,
    finishMoved: (time: string): Phrase => ({ strong: `Fin vers ${time}`, after: ' maintenant.' }),
    /** Après la phrase d'un plan refait (proposé : la spec dit seulement « puis la nouvelle heure de fin »). */
    finishAfter: (time: string) => `Fin vers ${time}.`,
    skipped: { strong: 'Remise à plus tard.' } satisfies Phrase,
    /** Proposé : sans réseau, l'écran sait seulement qu'une étape l'attend. */
    notSkippable: (titles: readonly string[]): Phrase => ({
      strong: 'On ne peut pas la passer :',
      after:
        titles.length === 0 ? ' une autre étape en a besoin.' : ` ${quotedList(titles)} ${titles.length === 1 ? 'en a' : 'en ont'} besoin.`,
    }),
    // Proposé : la spec dit les étapes remises « une à une » et la recette qui « ne sera pas dressée », sans en écrire la phrase.
    redo: { strong: 'À refaire :' } satisfies Phrase,
    dropped: (titles: readonly string[]): Phrase => ({
      strong: `On laisse tomber ${quotedList(titles)} :`,
      after: titles.length === 1 ? ' la recette ne sera pas dressée.' : ' les recettes ne seront pas dressées.',
    }),
    /** Proposé : « Je refais le plan. » quand d'autres restent. */
    left: (name: string, alone: boolean): Phrase => ({
      strong: `${name} s’en va ?`,
      after: alone ? ' Je refais le plan pour toi seul.' : ' Je refais le plan.',
    }),
    nobodyLeft: { strong: 'Plus personne en cuisine :', after: ' je mets en pause.' } satisfies Phrase,
    /** Proposé : la spec dit les recettes qui attendent l'appareil, que l'API ne rend pas. */
    outage: (code: string): Phrase => ({ strong: `Sans ${applianceName(code).the},`, after: ' je refais le plan.' }),
    // Proposé : la spec ne dit ni l'annulation faite, ni l'annulation refusée, ni l'envoi qui échoue.
    undone: { strong: `Ton ${quoted('Fait')} est annulé.` } satisfies Phrase,
    tooLate: { strong: 'Trop tard pour annuler :', after: ' la suite est déjà donnée.' } satisfies Phrase,
    failed: {
      done: { strong: `Ton ${quoted('Fait')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      undo: { strong: `${quoted('Annuler')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      claim: { strong: 'Cette étape ne t’est pas donnée.', after: ' Réessaie.' } satisfies Phrase,
      skip: { strong: `Ton ${quoted('Passer')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      failed: { strong: `${quoted('C’est raté')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      leave: { strong: 'Ce départ n’est pas noté.', after: ' Réessaie.' } satisfies Phrase,
      outage: { strong: 'Cet appareil n’est pas noté.', after: ' Réessaie.' } satisfies Phrase,
    },
  },
}
