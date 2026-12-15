import type { Kitchen, KitchenTimer, PendingGesture } from '../api/ressources/cooking-kitchen'

/** « + 5 min » rallonge de 5 minutes la fin d'un minuteur, ou l'heure de l'appui s'il sonnait déjà (§ 4.5, le contrat). */
const PLUS5_MS = 5 * 60_000

/** Un minuteur tel que l'écran le montre, avec les gestes de ce téléphone qui attendent encore leur envoi. */
export interface ShownTimer {
  timer: KitchenTimer
  /** Sa fin, à l'heure du serveur : celle de l'API, ou celle qu'un « + 5 min » en attente lui donnera. */
  endsAt: number
  /** Un « Sorti » ou un « + 5 min » de ce téléphone attend son envoi (« En attente. »). */
  waits: boolean
  /** « Sorti » attend, ou un « + 5 min » dont la nouvelle fin ne se sait pas : il ne sonne plus d'ici. */
  silenced: boolean
}

/**
 * Les minuteurs de l'écran lu, et ce qu'en font les gestes en file, dans l'ordre des appuis. Un « Sorti » en attente le fait taire. Un
 * « + 5 min » fait sans réseau porte le jeton de cette lecture et le temps écoulé depuis : l'API datera l'appui de la même heure, et
 * l'écran montre déjà la fin qu'elle posera ; sans jeton (envoyé en ligne, ou trop tard pour en avoir un), elle ne se sait qu'à la
 * relecture, et le minuteur se tait jusque-là.
 */
export function shownTimers(kitchen: Kitchen, pending: readonly PendingGesture[]): ShownTimer[] {
  const readAt = Date.parse(kitchen.server_now)
  return kitchen.timers.map((timer) => {
    let shown: ShownTimer = { timer, endsAt: Date.parse(timer.ends_at), waits: false, silenced: false }
    for (const { gesture } of pending) {
      if (gesture.kind === 'out' && gesture.target_id === timer.id) shown = { ...shown, waits: true, silenced: true }
      else if (gesture.kind === 'plus5' && gesture.target_id === timer.id) {
        const elapsed = gesture.sync_token === kitchen.sync_token ? gesture.elapsed_ms : null
        shown =
          elapsed == null
            ? { ...shown, waits: true, silenced: true }
            : { ...shown, waits: true, endsAt: Math.max(shown.endsAt, readAt + elapsed) + PLUS5_MS }
      }
    }
    return shown
  })
}

/**
 * « + 5 min » a quelque chose à rallonger : un minuteur à la demande, ou la cuisson d'un appareil. Un repos (sans appareil) ou un
 * préchauffage finit son étape à zéro, et l'API ne le rallonge plus (le contrat) : si c'était la dernière étape, la session est déjà finie.
 */
export const isExtendable = (timer: KitchenTimer) => timer.step_id === null || (timer.appliance !== null && timer.label_code === null)

/** Le minuteur sonne : il est à zéro, et aucun geste de ce téléphone ne l'a fait taire. */
export const isRinging = (shown: ShownTimer, now: number) => !shown.silenced && shown.endsAt <= now
