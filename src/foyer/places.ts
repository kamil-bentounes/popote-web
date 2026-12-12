import type { Foyer, MembreDuFoyer } from '../api/ressources/foyer'
import type { Invitation } from '../api/ressources/invitations'

/** Une place du foyer, telle que « Notre foyer » la montre. */
export type Place =
  | { type: 'membre'; membre: MembreDuFoyer }
  | { type: 'invitee'; invitation: Invitation }
  | { type: 'libre' }

/**
 * Les places, dans l'ordre de l'écran : la personne qui lit, puis les autres membres, puis les places libres. La première place libre est
 * celle de l'invitation suivie : la plus récente qui n'est pas acceptée (l'API les rend la plus récente d'abord). Une acceptée a déjà sa
 * personne parmi les membres, ou l'aura à la prochaine lecture du foyer : elle ne prend aucune place.
 */
export function placesDuFoyer(foyer: Foyer, invitations: readonly Invitation[]): Place[] {
  const membres = [...foyer.members].sort((a, b) => Number(b.is_me) - Number(a.is_me))
  const libres = Math.max(foyer.seats - membres.length, 0)
  const suivie = libres > 0 ? invitations.find((invitation) => invitation.status !== 'accepted') : undefined
  return [
    ...membres.map((membre): Place => ({ type: 'membre', membre })),
    ...Array.from({ length: libres }, (_, rang): Place => (rang === 0 && suivie !== undefined ? { type: 'invitee', invitation: suivie } : { type: 'libre' })),
  ]
}

/** L'invitation qui occupe une place, s'il y en a une. */
export const invitationSuivie = (places: readonly Place[]): Invitation | undefined =>
  places.find((place) => place.type === 'invitee')?.invitation
