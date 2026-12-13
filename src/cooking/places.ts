import type { SessionState } from '../api/ressources/cooking'

/** L'identifiant d'une session dans son adresse : un UUID, sinon la page est introuvable sans rien demander à l'API. */
export const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Une session ni rangée, ni arrêtée, ni annulée : celle qui a une étape en cours. */
export type OpenState = Exclude<SessionState, 'stored' | 'stopped' | 'cancelled'>

/** Une session qui a ses étapes à l'écran : ouverte, ou rangée sous les yeux du rangement, qui montre ce qu'il a rangé. */
export type StagedState = OpenState | 'stored'

export const isStaged = (state: SessionState): state is StagedState => state !== 'stopped' && state !== 'cancelled'

/** Une session s'annule et change de jour avant la cuisine seulement (§ 4.2) : au menu, aux courses ou prête. */
export const isBeforeCooking = (state: SessionState) => state === 'menu' || state === 'shopping' || state === 'ready'

/** Les écrans d'une session (§ 3) ; les courses sont celles du foyer (`/courses`), hors de la session. */
export type SessionPage = 'menu' | 'plan' | 'cuisine' | 'ranger'

/** Où mène une session : l'écran de son étape en cours, la liste de courses, ou l'entrée du monde une fois finie. */
export type Destination = SessionPage | 'courses' | 'entree'

const DESTINATION: Record<SessionState, Destination> = {
  menu: 'menu',
  shopping: 'courses',
  ready: 'plan',
  cooking: 'cuisine',
  paused: 'cuisine',
  to_store: 'ranger',
  stored: 'entree',
  stopped: 'entree',
  cancelled: 'entree',
}

export const destinationOf = (state: SessionState): Destination => DESTINATION[state]

// Le menu se reprend jusqu'à « C'est parti ! » (§ 4.2) ; les autres écrans n'agissent que sur la session à leur étape. Le rangement
// garde la session qu'il vient de ranger, le temps de sa fin (§ 12.3) ; il renvoie lui-même à l'entrée celle qu'il n'a pas rangée.
const SHOWN_IN: Record<SessionPage, readonly SessionState[]> = {
  menu: ['menu', 'shopping', 'ready'],
  plan: ['ready'],
  cuisine: ['cooking', 'paused'],
  ranger: ['to_store', 'stored'],
}

/** Cet écran agit-il sur une session dans cet état ? Sinon, l'adresse redirige vers l'étape en cours. */
export const pageShows = (page: SessionPage, state: SessionState): boolean => SHOWN_IN[page].includes(state)

/** Les quatre étapes du haut d'une session (§ 3), dans l'ordre. */
export const STAGES = ['menu', 'shopping', 'cooking', 'storing'] as const
export type Stage = (typeof STAGES)[number]

const STAGE: Record<OpenState, Stage> = {
  menu: 'menu',
  shopping: 'shopping',
  ready: 'cooking',
  cooking: 'cooking',
  paused: 'cooking',
  to_store: 'storing',
}

export interface StageView {
  stage: Stage
  status: 'done' | 'current' | 'upcoming'
  /** Où revenir en la touchant : une étape faite, tant que la cuisine n'a pas commencé ; `null` sinon. */
  back: 'menu' | 'courses' | null
}

const BACK: Partial<Record<Stage, 'menu' | 'courses'>> = { menu: 'menu', shopping: 'courses' }

/** Les étapes d'une session : faites avant la sienne, la sienne en cours, les autres à venir ; rangée, toutes faites. */
export function stagesOf(state: StagedState): StageView[] {
  const current = state === 'stored' ? STAGES.length : STAGES.indexOf(STAGE[state])
  const beforeCooking = isBeforeCooking(state)
  return STAGES.map((stage, rank) => {
    const status = rank < current ? 'done' : rank === current ? 'current' : 'upcoming'
    return { stage, status, back: status === 'done' && beforeCooking ? (BACK[stage] ?? null) : null }
  })
}
