import type { Arrival } from '../cooking/useKitchenGestures'
import type { Phrase } from './budget'
import { formatDuration, unitPlural } from '../recipes/format'
import { lowerFirst } from '../shopping/written'
import { agreedWith, applianceName, capitalized, listed } from './plan'

const quoted = (title: string) => `«\u00a0${title}\u00a0»`
const ARRIVE = 'Je suis là\u202f!'
const quotedList = (titles: readonly string[]) => listed(titles.map(quoted))
/** Proposé pour un autre que soi : « Rien pour Léa pour l'instant. » */
const nothingFor = (who: string) => `Rien pour ${who} pour l’instant.`
const NOTHING = nothingFor('toi')
const DRING = 'Dring\u202f!'
const token = (title: string, name: string, rank: number, count: number) =>
  count > 1 ? `${title} pour ${name}, ${rank} sur ${count}` : `${title} pour ${name}`
const countOf = (containers: number) => `${containers} ${containers > 1 ? 'barquettes' : 'barquette'}`
/** « du four », « des plaques », « de l'autocuiseur ». */
const fromThe = (the: string) =>
  the.startsWith('le ') ? `du ${the.slice(3)}` : the.startsWith('les ') ? `des ${the.slice(4)}` : `de ${the}`

interface Stopping {
  /** Ce que dit l'alarme : « Sors « Lasagnes » du four. » */
  phrase: (titles: string, the: string) => string
  /** Son bouton, au participe : « Sorti ». */
  answer: string
}
const TAKING_OUT: Stopping = { phrase: (titles, the) => `Sors ${titles} ${fromThe(the)}.`, answer: 'Sorti' }
const SWITCHING_OFF: Stopping = { phrase: (titles, the) => `Éteins ${the} de ${titles}.`, answer: 'Éteint' }
// Un plat se sort du four, de la friteuse à air ou du micro-ondes, les appareils où le plan ajoute « Sortir » (`exit_take_out`) ;
// ailleurs, rien ne se sort. Proposé : chaque geste autre que « Sors les lasagnes du four. ».
const STOPPING: Readonly<Record<string, Stopping>> = {
  four: TAKING_OUT,
  air_fryer: TAKING_OUT,
  micro_ondes: TAKING_OUT,
  plaques: { phrase: (titles) => `Retire ${titles} du feu.`, answer: 'Retiré' },
  autocuiseur: { phrase: (titles, the) => `Ouvre ${the} de ${titles}.`, answer: 'Ouvert' },
}
const stoppingOn = (code: string) => STOPPING[code] ?? SWITCHING_OFF

/** L'écran de cuisine (spec du monde Cuisiner, § 11.1). */
export const kitchen = {
  /** L'anneau : ce qui se voit, et ce qu'entend un lecteur d'écran (proposé). */
  progress: {
    shown: (done: number, total: number) => `${done} / ${total}`,
    said: (done: number, total: number) => `${done} ${done > 1 ? 'étapes faites' : 'étape faite'} sur ${total}`,
  },
  finish: (time: string) => `Fin vers ${time}`,
  /** Ce que fait l'autre : « Léa : rince le riz ». Proposé : quand il n'a pas de carte. */
  other: (name: string, gesture: string) => `${capitalized(name)}\u202f: ${gesture}`,
  otherWaiting: (name: string) => `${capitalized(name)}\u202f: rien pour l’instant`,
  /**
   * Un autre cuisinier, dans la cuisine rouverte sans réseau : aucun prénom n'est gardé sur l'appareil (§ 19). Sans majuscule, comme
   * « quelqu’un » : « À l’autre cuisinier » ; une phrase qui commence par un nom le capitalise.
   */
  otherCook: 'l’autre cuisinier',
  /** Un cuisinier d'un autre compte, qui n'est plus du foyer. */
  someone: 'quelqu’un',

  yours: 'À toi',
  /** Proposé : la carte d'un autre cuisinier, sur cet écran. */
  theirs: (name: string) => `À ${name}`,
  /** L'appareil et sa température : « Four · 180 °C ». */
  appliance: (name: string, temperature: string | null) => (temperature === null ? name : `${name} · ${temperature}`),
  duration: (duration: string) => `≈ ${duration}`,
  /** Proposé : sans réseau, une carte d'avance qui attend une cuisson ; l'heure, au plus tôt, que l'API a donnée (§ 19). */
  notBefore: (time: string) => `Pas avant ${time}`,
  /** Proposé : une étape de recette sans texte (la recette n'en écrit pas). */
  untitledStep: 'Une étape sans texte',
  /** La région `status` : ce qu'un lecteur d'écran entend quand la carte change. */
  announced: (owner: string, gesture: string) => `${capitalized(owner)}\u202f: ${gesture}`,

  /** Le dos de la carte (proposé : le nom du bouton et ses titres) ; une carte d'un autre se nomme par lui. */
  flip: (name: string | null) => (name === null ? 'Retourner la carte' : `Retourner la carte de ${name}`),
  ingredientsOf: (title: string) => `Les ingrédients de ${quoted(title)}`,
  ingredientsLoading: 'Je cherche les ingrédients…',
  ingredientsFailed: 'Les ingrédients ne se lisent pas pour l’instant.',
  /** Au dos de la carte, à la place de la quantité d'un aliment dont la session fait sans (« On fait sans » aux courses). */
  doingWithout: 'On fait sans',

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
    cook: (name: string): Phrase => ({ strong: NOTHING, after: ` ${capitalized(name)} s’en occupe.` }),
    alone: { strong: NOTHING } satisfies Phrase,
    /** Proposé : hors de l'équipage, ou parti (« Je m'en vais »). */
    away: { strong: 'Tu n’es pas en cuisine.' } satisfies Phrase,
  },

  meanwhile: 'Pendant ce temps',
  noTimer: 'Les minuteurs s’affichent ici',
  /** Proposé : un minuteur à la demande, sans appareil. */
  timerWithoutAppliance: 'Minuteur',
  timerName: (where: string, titles: readonly string[]) => [where, ...(titles.length > 0 ? [titles.join(' + ')] : [])].join(' · '),
  ringing: 'sonne',

  /**
   * L'alarme d'un minuteur à zéro (§ 11.3). Proposé : le nom du dialogue, celui de ses boutons quand il en montre plusieurs, et les
   * phrases autres que « Sors les lasagnes du four. » et « Les lasagnes attendent depuis 12 min. ».
   */
  alarm: {
    label: 'Un minuteur sonne',
    dring: DRING,
    /** Le bouton qui finit l'étape et son geste de sortie : « Sorti » au four, « Retiré » sur les plaques. */
    stopped: (code: string) => stoppingOn(code).answer,
    /** Rien n'est à sortir d'un four qui chauffe ni d'un minuteur sans appareil : on dit qu'on a entendu. */
    seen: 'Vu',
    plus5: '+ 5 min',
    /** « Sorti, Four · Lasagnes » : le nom commence par le mot affiché (WCAG 2.5.3). */
    of: (action: string, timer: string) => `${action}, ${timer}`,
    /** Ce qu'entend un lecteur d'écran, une fois : « Dring ! Sors « Lasagnes » du four. » */
    said: (phrase: string) => `${DRING} ${phrase}`,
    stop: (titles: readonly string[], code: string) => stoppingOn(code).phrase(quotedList(titles), applianceName(code).the),
    hot: (code: string) => {
      const { the, plural } = applianceName(code)
      return `${capitalized(the)} ${plural ? 'sont' : 'est'} ${agreedWith(code, 'chaud')}.`
    },
    applianceDone: (code: string) => {
      const { the, plural } = applianceName(code)
      return `${capitalized(the)} ${plural ? 'ont' : 'a'} fini.`
    },
    timeUp: (titles: readonly string[]) => `Le temps de ${quotedList(titles)} est écoulé.`,
    /** Il sonne sur chaque téléphone de la session, pas seulement chez qui l'a lancé. */
    onDemand: 'Le minuteur est fini.',
    rang: 'Le minuteur a sonné.',
    /** Sans réponse au bout de 10 minutes, l'alarme se tait et dit qui attend : les plats, sinon l'appareil, sinon le minuteur. */
    waitsSince: (titles: readonly string[], code: string | null, minutes: number) => {
      const since = `depuis ${formatDuration(minutes)}.`
      if (titles.length > 0) return `${quotedList(titles)} ${titles.length === 1 ? 'attend' : 'attendent'} ${since}`
      if (code === null) return `Le minuteur attend ${since}`
      const { the, plural } = applianceName(code)
      return `${capitalized(the)} ${plural ? 'attendent' : 'attend'} ${since}`
    },
  },

  /** « … » et le mode d'un seul écran pour deux. Proposé : le nom du bouton, le titre de la feuille et le retour. */
  more: 'Plus d’actions',
  actions: 'En cuisine',
  share: 'On partage cet écran',
  unshare: 'Chacun son téléphone',

  /**
   * Un minuteur à la demande (§ 11.3), sans la voix (M12) : depuis « … ». Proposé : la spec ne le dit qu'à la voix (« Popote, un
   * minuteur de 8 minutes »).
   */
  customTimer: {
    open: 'Un minuteur',
    minutes: 'Combien de minutes\u202f?',
    start: 'Lancer',
    bounds: (min: number, max: number) => `Entre ${min} et ${max} minutes.`,
    wholeMinutes: (min: number, max: number) => `Un nombre entier de minutes, entre ${min} et ${max}.`,
  },

  /** Ce que l'appareil ne permet pas, une ligne chacun (§ 19). */
  fallbacks: {
    keepScreenOn: 'Garde ton écran allumé pendant la cuisine.',
    keepPopoteOpen: 'Garde Popote ouverte\u202f: je ne pourrai pas te prévenir autrement.',
  },

  /** Les gestes (§ 11.2). Sur un écran à plusieurs cartes, un lecteur d'écran entend pour qui (proposé : « , pour Tom »). */
  done: 'Fait',
  undo: 'Annuler',
  forCook: (name: string) => `, pour ${name}`,
  undoLast: 'Annuler le dernier Fait',
  help: (name: string) => `Aider ${name}`,
  skip: 'Passer',
  trouble: 'Un souci',
  failed: 'C’est raté',
  failedQuestion: { strong: 'Raté\u202f?', after: ' Je la refais, ou on laisse tomber cette recette\u202f?' } satisfies Phrase,
  redo: 'Je la refais',
  drop: 'On laisse tomber',
  /**
   * « Il me manque un ingrédient » (§ 11.2) : les phrases de « Pas trouvé » (§ 9.4). Proposé : « Lequel ? » pour une carte à
   * plusieurs ingrédients, et « Enlever du menu » sous la phrase de « Retirer » (§ 9.3), dont la question ne se pose pas ici.
   */
  missing: {
    open: 'Il me manque un ingrédient',
    which: 'Lequel\u202f?',
    noneKnown: 'Je ne reconnais aucun ingrédient de cette étape.',
    dropRecipe: 'Enlever du menu',
  },
  /** Dans « … » (§ 11.4) : qui tient le téléphone ou un autre cuisinier s'en va, un appareil n'est plus là. */
  leave: 'Je m’en vais',
  /** Hors de « … » : parti, qui tient le téléphone revient. */
  arrive: ARRIVE,
  leaves: (name: string) => `${capitalized(name)} s’en va`,
  taken: (code: string) => {
    const { the, plural } = applianceName(code)
    return `${capitalized(the)} ${plural ? 'sont' : 'est'} ${agreedWith(code, 'pris')}`
  },
  /** Proposé : « … » rend l'appareil pris, comme « Je rallume le four ». */
  free: (code: string) => {
    const { the, plural } = applianceName(code)
    return `${capitalized(the)} ${plural ? 'sont libres' : 'est libre'}`
  },
  /** Un appareil pris (§ 11.4), sur chaque téléphone : ce qui l'attend, et les choix du § 10.1. */
  applianceOut: {
    waiting: (code: string, titles: readonly string[]): Phrase => ({
      strong: `Sans ${applianceName(code).the}`,
      after: `, ${quotedList(titles)} ${titles.length === 1 ? 'attend' : 'attendent'}.`,
    }),
    turnOn: (code: string) => `Je rallume ${applianceName(code).the}`,
    /** Toutes les recettes qui attendent s'enlèvent : « Je l'enlève » ; sinon, le bouton nomme celles qui partent (proposé). */
    remove: (titles: readonly string[], all: boolean) => {
      if (!all) return `J’enlève ${quotedList(titles)}`
      return titles.length === 1 ? 'Je l’enlève' : 'Je les enlève'
    },
  },

  /** La bulle de Popote, région `status` (proposé : son nom). */
  popote: 'Popote',
  notices: {
    stale: { strong: 'Le plan a changé.', after: ' Regarde ta nouvelle carte.' } satisfies Phrase,
    /** Proposé : un geste fait sans réseau que le plan refait entre-temps refuse au retour ; sans le dire, il serait perdu en silence. */
    lost: (gesture: 'done' | 'skip'): Phrase => ({
      strong: 'Le plan a changé\u202f:',
      after: ` ton ${quoted(gesture === 'done' ? 'Fait' : 'Passer')} sans réseau ne compte pas. Regarde ta nouvelle carte.`,
    }),
    /** Proposé : le geste d'un cuisinier noté parti (un « Fait » d'un autre téléphone, ou en file depuis son départ). */
    away: { strong: 'Tu n’es pas en cuisine\u202f:', after: ` ${quoted(ARRIVE)} t’y remet.` } satisfies Phrase,
    /** Proposé : le même geste sur la carte d'un autre cuisinier ; parti, il n'est plus dans l'écran relu, qui ne sait plus le nommer. */
    otherAway: { strong: 'Ce cuisinier n’est plus en cuisine.' } satisfies Phrase,
    /** Proposé : « Reprendre » d'une personne hors de l'équipage, quand plus personne n'est en cuisine. */
    nobodyIn: {
      strong: 'Personne n’est en cuisine\u202f:',
      after: ` un cuisinier dit d’abord ${quoted(ARRIVE)}.`,
    } satisfies Phrase,
    taken: (name: string): Phrase => ({ strong: `${capitalized(name)} l’a déjà prise.` }),
    /** Proposé : l'étape n'est plus dans ce que l'écran voit des autres. */
    takenUnknown: { strong: 'Elle est déjà prise.' } satisfies Phrase,
    finishMoved: (time: string): Phrase => ({ strong: `Fin vers ${time}`, after: ' maintenant.' }),
    /** Après la phrase d'un plan refait (proposé : la spec dit seulement « puis la nouvelle heure de fin »). */
    finishAfter: (time: string) => `Fin vers ${time}.`,
    skipped: { strong: 'Remise à plus tard.' } satisfies Phrase,
    /** Proposé : l'étape passée revient aussitôt quand le cuisinier n'a plus rien d'autre à faire. */
    skippedComesBack: { strong: 'Rien d’autre à faire avant elle\u202f:', after: ' la revoici.' } satisfies Phrase,
    /** Proposé : sans réseau, l'écran sait seulement qu'une étape l'attend. */
    notSkippable: (titles: readonly string[]): Phrase => ({
      strong: 'On ne peut pas la passer\u202f:',
      after:
        titles.length === 0 ? ' une autre étape en a besoin.' : ` ${quotedList(titles)} ${titles.length === 1 ? 'en a' : 'en ont'} besoin.`,
    }),
    // Proposé : la spec dit les étapes remises « une à une » et la recette qui « ne sera pas dressée », sans en écrire la phrase.
    redo: { strong: 'À refaire\u202f:' } satisfies Phrase,
    dropped: (titles: readonly string[]): Phrase => ({
      strong: `On laisse tomber ${quotedList(titles)}\u202f:`,
      after: titles.length === 1 ? ' la recette ne sera pas dressée.' : ' les recettes ne seront pas dressées.',
    }),
    /** Proposé : « Je refais le plan. » quand d'autres restent. */
    left: (name: string, alone: boolean): Phrase => ({
      strong: `${capitalized(name)} s’en va\u202f?`,
      after: alone ? ' Je refais le plan pour toi seul.' : ' Je refais le plan.',
    }),
    /** Proposé : la spec dit « Léa est là ! Je lui donne la sauce. » ; l'écran ne connaît que sa carte, et parfois rien de prêt pour lui. */
    arrived: (name: string, gesture: string | null): Phrase => ({
      strong: `${name} est là\u202f!`,
      after: gesture === null ? ' Je refais le plan.' : ` Je lui donne\u202f: ${/[.!?…]$/.test(gesture) ? gesture : `${gesture}.`}`,
    }),
    /** Proposé : sur le téléphone de qui s'en va, la spec ne dit que la phrase de ceux qui restent. */
    gone: { strong: 'C’est noté\u202f:', after: ' je refais le plan sans toi.' } satisfies Phrase,
    /** Proposé : la spec ne dit que la phrase de ceux qui restent (« Léa est là ! Je lui donne la sauce. »). */
    back: {
      first: { strong: 'Te voilà\u202f!', after: ' Je refais le plan avec toi.' },
      again: { strong: 'Te revoilà\u202f!', after: ' Je refais le plan avec toi.' },
    } satisfies Record<Arrival, Phrase>,
    nobodyLeft: { strong: 'Plus personne en cuisine\u202f:', after: ' je mets en pause.' } satisfies Phrase,
    /** Proposé : ce qui attend l'appareil se dit sous la bulle, sur chaque téléphone (`applianceOut`). */
    outage: (code: string): Phrase => ({ strong: 'C’est noté\u202f:', after: ` je refais le plan sans ${applianceName(code).the}.` }),
    returned: (code: string): Phrase => {
      const { the, plural } = applianceName(code)
      return { strong: `${capitalized(the)} ${plural ? 'sont' : 'est'} de retour\u202f:`, after: ' je refais le plan.' }
    },
    stillStarted: { strong: 'Une recette est déjà commencée\u202f:', after: ' elle reste au menu.' } satisfies Phrase,
    /** Proposé : la spec ne dit ni le minuteur lancé, ni le refus de l'API (« arrêtes-en un » : à l'écran, on le sort). */
    timer: (duration: string): Phrase => ({ strong: `C’est parti pour ${duration}.` }),
    tooManyTimers: { strong: 'Dix minuteurs tournent déjà\u202f:', after: ' sors-en un d’abord.' } satisfies Phrase,
    // Proposé : la spec ne dit pas « Je suis là ! » dans une cuisine qui a déjà ses quatre cuisiniers.
    crewFull: { strong: 'La cuisine est complète\u202f:', after: ' quatre cuisiniers au plus.' } satisfies Phrase,
    // Proposé : la spec ne dit ni l'annulation faite, ni l'annulation refusée, ni l'envoi qui échoue.
    undone: { strong: `Ton ${quoted('Fait')} est annulé.` } satisfies Phrase,
    tooLate: { strong: 'Trop tard pour annuler\u202f:', after: ' la suite est déjà donnée.' } satisfies Phrase,
    // Proposé : la spec dit seulement que Popote « le note et on continue » quand rien n'est possible.
    replaced: (name: string): Phrase => ({ strong: 'C’est noté\u202f:', after: ` ${lowerFirst(name)} à la place.` }),
    without: (name: string): Phrase => ({ strong: 'C’est noté\u202f:', after: ` on fait sans ${lowerFirst(name)}.` }),
    noted: { strong: 'Je le note,', after: ' et on continue.' } satisfies Phrase,
    missingRefused: { strong: 'Ce choix ne va plus.', after: ' Redis-moi ce qui manque.' } satisfies Phrase,
    failed: {
      done: { strong: `Ton ${quoted('Fait')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      undo: { strong: `${quoted('Annuler')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      claim: { strong: 'Cette étape ne t’est pas donnée.', after: ' Réessaie.' } satisfies Phrase,
      skip: { strong: `Ton ${quoted('Passer')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      failed: { strong: `${quoted('C’est raté')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      missing: { strong: 'Ce manque n’est pas noté.', after: ' Réessaie.' } satisfies Phrase,
      leave: { strong: 'Ce départ n’est pas noté.', after: ' Réessaie.' } satisfies Phrase,
      arrive: { strong: 'Ton retour n’est pas noté.', after: ' Réessaie.' } satisfies Phrase,
      outage: { strong: 'Cet appareil n’est pas noté.', after: ' Réessaie.' } satisfies Phrase,
      return: { strong: 'Le retour de l’appareil n’est pas noté.', after: ' Réessaie.' } satisfies Phrase,
      remove: { strong: 'Ce n’est pas enlevé.', after: ' Réessaie.' } satisfies Phrase,
      out: { strong: 'L’alarme n’est pas arrêtée.', after: ' Réessaie.' } satisfies Phrase,
      plus5: { strong: `${quoted('+ 5 min')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
      timer: { strong: 'Ton minuteur n’est pas lancé.', after: ' Réessaie.' } satisfies Phrase,
      pause: { strong: 'La pause n’est pas partie.', after: ' Réessaie.' } satisfies Phrase,
      resume: { strong: `${quoted('Reprendre')} n’est pas parti.`, after: ' Réessaie.' } satisfies Phrase,
    },
  },
  /** La pause (§ 11.6) : la session est en pause pour tout le monde. */
  paused: {
    label: 'La pause',
    open: 'Pause',
    said: { strong: 'En pause.', after: ' Les minuteurs continuent. On reprend quand tu veux.' } satisfies Phrase,
    /** Après plus de 24 heures. */
    long: { strong: 'On reprend, ou on arrête\u202f?' } satisfies Phrase,
    /** Proposé : « Je suis là ! » pendant la pause, qui ne la reprend pas ; la spec ne dit que l'arrivée en cuisine. */
    back: {
      first: { strong: 'Te voilà\u202f!', after: ' On reprend quand tu veux.' },
      again: { strong: 'Te revoilà\u202f!', after: ' On reprend quand tu veux.' },
    } satisfies Record<Arrival, Phrase>,
    resume: 'Reprendre',
  },
  /** « Arrêter la session » et « Terminer quand même » (§ 11.6), recette par recette. */
  end: {
    stop: 'Arrêter la session',
    finish: 'Terminer quand même',
    /** Proposé : la spec dit « Le gratin : il est cuit ? » ; un titre ne dit ni son article ni son genre. */
    cooked: (title: string): Phrase => ({ strong: `${quoted(title)}\u202f:`, after: ' c’est cuit\u202f?' }),
    yes: 'Oui',
    no: 'Non',
    /** « Terminer quand même » nomme d'abord les étapes qui restent (proposé). */
    stepsLeft: 'Il reste\u202f:',
    // Proposé : la spec ne dit ni la lecture, ni la cuisine qui a bougé, ni l'envoi qui échoue.
    reading: 'Je regarde où en est la cuisine…',
    readFailed: 'La cuisine ne se lit pas pour l’instant.',
    outdated: { strong: 'Ça a bougé en cuisine\u202f:', after: ' je redemande.' } satisfies Phrase,
    failed: { strong: 'Ce n’est pas parti.', after: ' Réessaie.' } satisfies Phrase,
  },
  /** Ce que la session a pris au placard (§ 12.4) ; le rangement la reprend telle quelle. */
  pantry: {
    intro: 'Je retire du placard ce que la session a pris.',
    /** Proposé : « Ne touche pas au placard » coché, la carte dit ce qui se passe (§ 12.4 « laisse tout tel quel »). */
    untouchedIntro: 'Je laisse le placard tel quel.',
    see: 'Voir',
    line: (label: string, before: string, after: string) => `${label}\u202f: ${before}, il en reste ${after}`,
    /** Proposé : la spec dit « toucher une ligne corrige ce qui reste », sans dire comment. */
    remaining: (label: string, unit: string) => `${label}\u202f: il en reste combien, ${unit}\u202f?`,
    inGrams: 'en grammes',
    inPieces: 'en pièces',
    /** « en boîtes », « en gousses » : l'unité du compte, au pluriel. */
    inUnits: (unit: string) => `en ${unitPlural(unit)}`,
    inCentilitres: 'en centilitres',
    keep: 'Garder',
    bounds: (most: string) => `Un nombre entier, de 0 à ${most}.`,
    /** Proposé : un liquide se corrige en centilitres, la brique le dit ainsi. */
    volumeBounds: (most: string) => `En centilitres, de 0 à ${most}, au dixième près.`,
    most: (most: string) => `Au plus ${most}, ce que le placard avait.`,
    uncountable: (count: number) =>
      count > 1 ? `${count} ingrédients que je ne sais pas compter` : 'Un ingrédient que je ne sais pas compter',
    untouched: 'Ne touche pas au placard',
  },
  /** La dernière étape faite (§ 11.6) : la durée réelle et l'écart au plan. */
  cooked: {
    title: 'C’est cuit\u202f!',
    line: (duration: string, gap: string) => `${duration}, ${gap}.`,
    /** Proposé : à moins de 5 minutes du plan. */
    onTime: 'presque pile',
    shorter: (gap: string) => `${gap} de moins que prévu`,
    longer: (gap: string) => `${gap} de plus`,
    /** Proposé : la spec dit « puis le rangement ». */
    next: 'On range',
  },
  /**
   * Dresser (§ 12.1) : les barquettes de chacun, jamais un objectif. Proposé : le plat sans poids estimé, la feuille du partage, le
   * bouton qui pose le poids, l'erreur du champ, le dressage changé par l'autre et les pannes.
   */
  dressing: {
    said: (containers: number): Phrase => ({ strong: 'On dresse\u202f!', after: ` ${countOf(containers)}.` }),
    reading: 'Je regarde le dressage…',
    readFailed: 'Le dressage ne se lit pas pour l’instant.',
    card: (title: string, containers: number) => `${title} · ${countOf(containers)}`,
    /** « Sam : 2 × 310 g », « Léa : 255 g », « Léa : 266 g + 268 g ». */
    share: (name: string, weights: string) => `${name}\u202f: ${weights}`,
    same: (count: number, weight: string) => (count > 1 ? `${count} × ${weight}` : weight),
    byGoals: 'selon vos objectifs',
    /** Proposé : personne du foyer n'a d'objectifs, les poids sont égaux. */
    equalShares: 'parts égales',
    estimated: 'estimé',
    weighed: 'pesé',
    valuesUnknown: 'Valeurs inconnues\u202f: parts égales.',
    /** Un partage posé à la main : les comptes de chacun le disent, « parts égales » le contredirait. */
    valuesUnknownSplit: 'Valeurs inconnues.',
    toWeigh: 'Je ne sais pas ce que pèse ce plat\u202f: pèse-le, je partage ensuite.',
    complement: (grams: string) => `Pour toi\u202f: + ${grams} de skyr, il manque des protéines.`,
    light: (proposed: number, containers: number): Phrase => ({
      strong: 'C’est léger.',
      after: ` J’en fais ${proposed} au lieu de ${containers}\u202f?`,
    }),
    heavy: (proposed: number): Phrase => ({ strong: 'C’est copieux.', after: ` J’en fais ${proposed}\u202f?` }),
    yes: 'Oui',
    weigh: 'Peser le plat',
    weight: (title: string) => `Le plat de ${quoted(title)}, cuit, sans son récipient`,
    weightHelp: 'En grammes.',
    weightBounds: (max: string) => `Un nombre entier de grammes, de 1 à ${max}.`,
    send: 'C’est pesé',
    unlikely: (weight: string): Phrase => ({ strong: `${weight}, sans le récipient\u202f?` }),
    correct: 'Je corrige',
    weighedSaid: { strong: 'Pesé\u202f!', after: ' Les poids sont justes maintenant.' } satisfies Phrase,
    changeSplit: 'Changer le partage',
    changeCount: 'Changer le nombre',
    /** Le nom d'un bouton : avec deux recettes, deux « Peser le plat » ou « Changer le partage » se distinguent par leur plat. */
    ofDish: (label: string, title: string) => `${label} de ${quoted(title)}`,
    splitTitle: (title: string) => `${title}\u202f: combien pour chacun\u202f?`,
    countTitle: (title: string) => `${title}\u202f: combien de barquettes\u202f?`,
    fewer: (name: string) => `Une de moins pour ${name}`,
    more: (name: string) => `Une de plus pour ${name}`,
    total: (containers: number) => `${countOf(containers)} en tout.`,
    noted: 'C’est noté',
    equal: 'Parts égales',
    outdated: { strong: 'Le dressage vient de changer.', after: ' Regarde, et recommence.' } satisfies Phrase,
    failed: { strong: 'Ce n’est pas parti.', after: ' Réessaie.' } satisfies Phrase,
  },
  /**
   * Où ranger, et « Tout ranger » (§ 12.2, § 12.3). Proposé : la phrase quand tout va d'un côté, le nom des jetons, la lecture, le
   * plat qui attend la balance, « Cuit le » sorti des bornes et la fin d'une seule part. Le dressage changé nomme l'autre quand l'API
   * le dit ; sinon (un jeton refusé, l'autre sans prénom), la phrase ne nomme personne.
   */
  storing: {
    title: 'Où je les range\u202f?',
    fridge: 'Frigo (4 jours)',
    freezer: 'Congélateur (3 mois)',
    /** `before` : le lendemain du dernier jour du frigo, « jeudi ». */
    said: (fridge: number, freezer: number, before: string): Phrase =>
      freezer === 0
        ? { strong: `${fridge} au frigo.`, after: ` À manger avant ${before}.` }
        : fridge === 0
          ? { strong: `${freezer} au congélateur.` }
          : { strong: `${fridge} au frigo, ${freezer} au congélateur.`, after: ` À manger avant ${before} pour le frigo.` },
    /**
     * Un jeton, et ce que le toucher en fait : « Lasagnes pour Sam : mettre au congélateur ». Le rang dans la colonne quand elle en a
     * plusieurs de la même recette pour la même personne (« Lasagnes pour Sam, 1 sur 2 ») : au lecteur d'écran, chacun a son nom.
     */
    toFreezer: (title: string, name: string, rank: number, count: number) => `${token(title, name, rank, count)}\u202f: mettre au congélateur`,
    toFridge: (title: string, name: string, rank: number, count: number) => `${token(title, name, rank, count)}\u202f: mettre au frigo`,
    /** Un jeton qui ne change pas de colonne : le congélateur n'est plus offert. */
    token,
    /** Cuit il y a plus de deux jours (§ 12.2, règles de « Semaine et Frigo ») : le congélateur n'est plus offert. Proposé. */
    tooLateToFreeze: (fridge: number, before: string): Phrase => ({
      strong: 'Trop tard pour congeler.',
      after: ` ${fridge} au frigo, à manger avant ${before}.`,
    }),
    notFreezable: (title: string, count: number, until: string): Phrase => ({
      strong: `${quoted(title)} ne se congèle pas\u202f:`,
      after: ` ${count} à manger d’ici ${until}.`,
    }),
    /** La recette ne dit pas si elle se congèle : Popote la garde au frigo sans affirmer qu'elle ne se congèle pas. */
    freezableUnknown: (title: string, count: number, until: string): Phrase => ({
      strong: `Je ne sais pas si ${quoted(title)} se congèle\u202f:`,
      after: ` ${count} à manger d’ici ${until}.`,
    }),
    cookedOn: 'Cuit le',
    today: 'Aujourd’hui',
    yesterday: 'Hier',
    /** Le gluon de mots (U+2060) empêche la pastille de se couper au trait d'union ; Nunito n'a pas de trait d'union insécable. */
    dayBefore: 'Avant-\u2060hier',
    reading: 'Je regarde où ranger…',
    readFailed: 'Où ranger ne se lit pas pour l’instant.',
    toWeigh: 'Pèse d’abord le plat qui attend la balance\u202f: je te dis ensuite où ranger.',
    cool: 'Laisse tiédir avant de fermer les barquettes.',
    store: 'Tout ranger',
    changed: (name: string | null): Phrase => ({
      strong: name === null ? 'Le dressage vient de changer.' : `${name} vient de changer le dressage.`,
      after: ' Regarde, et range.',
    }),
    pantryChanged: { strong: 'Le placard vient de changer.', after: ' Relis-le, et range.' } satisfies Phrase,
    /** « Tout ranger » refusé : minuit est passé, et il est devenu trop tard pour congeler. Proposé. */
    freezeTooLate: { strong: 'Trop tard pour congeler.', after: ' Tout va au frigo\u202f: regarde, et range.' } satisfies Phrase,
    tooFar: { strong: 'Ce jour est trop loin.', after: ' Je reprends aujourd’hui.' } satisfies Phrase,
    stamp: 'Rangé',
    stored: (portions: number): Phrase => ({
      strong: portions > 1 ? `${portions} parts rangées\u202f!` : 'Une part rangée\u202f!',
      after: ' Je les place dans votre semaine\u202f?',
    }),
    /**
     * Rangé par un autre « Tout ranger » (l'autre téléphone, ou soi d'un autre appareil quand `by` est nul) : ce qu'il a rangé, et le
     * jour de cuisson qu'il a dit, « hier ».
     */
    storedElsewhere: (by: string | null, portions: number, cookedDay: string): Phrase => ({
      strong: by === null ? 'Déjà tout rangé\u202f:' : `${by} a déjà tout rangé\u202f:`,
      after: ` ${portions > 1 ? `${portions} parts, cuites` : 'une part, cuite'} ${cookedDay}. Je les place dans votre semaine\u202f?`,
    }),
    /** « Cuit le » ou le placard choisis sur cet écran, que l'autre « Tout ranger » n'a pas emportés. */
    lost: 'Ce que tu avais choisi ici («\u202fCuit le\u202f», placard) n’a pas été pris.',
    place: 'Oui, place-les',
    later: 'Plus tard',
  },
  /**
   * La carte « La session », à la fin (§ 12.5). Proposé : le nom des pouces, la réponse « Pas tout de suite », la fermeture, l'envoi
   * qui échoue, et « Environ » devant les courses par part d'une sortie qui portait autre chose que la session (§ 13).
   */
  sessionEnd: {
    title: 'La session',
    duration: (duration: string) => `${duration} en cuisine`,
    /** « 6,60 € de courses par part » */
    perPart: (amount: string, approximate: boolean) => `${approximate ? 'Environ ' : ''}${amount} de courses par part`,
    again: 'On refait\u202f?',
    up: (title: string) => `${title}\u202f: on aime`,
    down: (title: string) => `${title}\u202f: pas pour nous`,
    ask: 'Plus jamais, ou juste pas tout de suite\u202f?',
    never: 'Plus jamais',
    notNow: 'Pas tout de suite',
    close: 'Fermer',
    failed: 'Ce n’est pas parti. Réessaie.',
    // Proposé : le bilan ne nomme pas l'appareil (« au four ») ; seules les cuissons se rallongent.
    longer: (title: string, minutes: string): Phrase => ({ strong: `${title}\u202f:`, after: ` ${minutes} de cuisson la prochaine fois\u202f?` }),
    yes: 'Oui',
    no: 'Non',
    /** La réponse gardée, la sienne ou celle que l'autre a donnée avant, au nom de sa recette comme la question (Proposé). */
    decided: ({ title, accepted, minutes, already }: { title: string; accepted: boolean; minutes: string; already: boolean }): Phrase => {
      const kept = accepted ? `${minutes} la prochaine fois` : 'rien ne change'
      return { strong: `${title}\u202f:`, after: already ? ` déjà répondu, ${kept}.` : accepted ? ` ${kept}, c’est noté.` : ` d’accord, ${kept}.` }
    },
  },
  /**
   * Parler à Popote en cuisine (§ 11.5). Proposé : tout, sauf la quantité (« **40 cl**, pour 4 parts. ») ; la spec ne dit ni le nom du
   * micro, ni les réponses autres que la quantité, ni ce qu'elle répond à une phrase qu'elle ne comprend pas.
   */
  voice: {
    hold: 'Maintenir pour parler',
    handsFree: 'Mains libres',
    /** Ce qu'implique le micro ouvert, sans rien promettre de faux (§ 11.5) : le service de dictée du navigateur entend tout. */
    handsFreeConsent:
      'Ton appareil écoute tant que cet écran est ouvert, et son service de dictée peut recevoir ce qu’il entend. Popote, elle, n’en garde rien.',
    open: 'Micro ouvert',
    notUnderstood: {
      strong: 'Je n’ai pas compris.',
      after: ` Dis par exemple ${quoted('c’est fait')}, ${quoted('répète')} ou ${quoted('pause')}.`,
    } satisfies Phrase,
    silence: { strong: 'Je n’ai rien entendu.', after: ' Garde le doigt sur le micro pendant que tu parles.' } satisfies Phrase,
    refused: { strong: 'Le micro est refusé.', after: ' Autorise-le dans les réglages du navigateur, ou fais-le au doigt.' } satisfies Phrase,
    failed: { strong: 'Je n’ai pas pu écouter.', after: ' Réessaie, ou fais-le au doigt.' } satisfies Phrase,
    /** Un seul appareil écoute par session (§ 11.5, critère 52) : la phrase de la spec, et sa variante proposée quand c'est le mien. */
    taken: (name: string): Phrase => ({ strong: `${capitalized(name)} écoute déjà sur son téléphone.` }),
    takenByMe: { strong: 'Tu écoutes déjà sur un autre appareil.' } satisfies Phrase,
    /** Une fiche sans parts donne sa quantité écrite, sans échelle. */
    quantity: (quantity: string, servings: number | null): Phrase => ({
      strong: quantity,
      after: servings === null ? '.' : `, pour ${servings} ${servings > 1 ? 'parts' : 'part'}.`,
    }),
    noQuantity: (ingredient: string): Phrase => ({ strong: `${capitalized(ingredient)}\u202f:`, after: ' la recette ne dit pas combien.' }),
    noIngredient: { strong: 'Je ne trouve pas cet ingrédient', after: ' dans les recettes.' } satisfies Phrase,
    /** Le reste d'un minuteur : celui de l'appareil, sinon de ses recettes, sinon d'un minuteur à la demande. */
    timeLeft: (duration: string, code: string | null, titles: readonly string[]): Phrase => ({
      strong: `Encore ${duration}`,
      after: ` pour ${code !== null ? applianceName(code).the : titles.length > 0 ? quotedList(titles) : 'ton minuteur'}.`,
    }),
    noTimer: (code: string | null): Phrase =>
      code === null ? { strong: 'Aucun minuteur ne tourne.' } : { strong: 'Aucun minuteur ne tourne', after: ` pour ${applianceName(code).the}.` },
    nothingToFinish: { strong: 'Pas d’étape à finir', after: ' pour l’instant.' } satisfies Phrase,
    alreadyPaused: { strong: 'C’est déjà en pause.' } satisfies Phrase,
    nothingToUndo: { strong: 'Rien à annuler.' } satisfies Phrase,
    timerOffline: { strong: 'Sans réseau,', after: ' pas de minuteur à la demande.' } satisfies Phrase,
  },
}
