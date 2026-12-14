import type { Foyer, MembreDuFoyer } from '../api/ressources/foyer'
import type { Invitation } from '../api/ressources/invitations'
import { MEMBER_TONES, memberTone, type MemberTone } from '../ui/memberTone'

/** Une place du foyer, telle que « Notre foyer » la montre. */
export type Place =
  | { type: 'membre'; membre: MembreDuFoyer }
  | { type: 'invitee'; invitation: Invitation }
  /** L'invitée vient d'arriver : l'écran l'a vue acceptée avant que le foyer relu ne la compte parmi les membres. */
  | { type: 'arrivee'; invitation: Invitation }
  | { type: 'libre' }

/**
 * Les places, dans l'ordre de l'écran : la personne qui lit, puis les autres membres, puis les places libres. La première place libre est
 * celle de l'invitation suivie : la plus récente qui n'est pas acceptée (l'API les rend la plus récente d'abord). Une acceptée a déjà sa
 * personne parmi les membres, ou l'aura à la prochaine lecture du foyer : elle ne prend aucune place, sauf `arrivee`, celle que l'écran
 * a vue passer à l'acceptation, qui garde la place jusqu'à cette lecture.
 */
export function placesDuFoyer(foyer: Foyer, invitations: readonly Invitation[], arrivee?: Invitation): Place[] {
  const membres = [...foyer.members].sort((a, b) => Number(b.is_me) - Number(a.is_me))
  const libres = Math.max(foyer.seats - membres.length, 0)
  const suivie = libres > 0 ? invitations.find((invitation) => invitation.status !== 'accepted') : undefined
  return [
    ...membres.map((membre): Place => ({ type: 'membre', membre })),
    ...Array.from({ length: libres }, (_, rang): Place => {
      if (rang > 0) return { type: 'libre' }
      if (arrivee !== undefined) return { type: 'arrivee', invitation: arrivee }
      return suivie === undefined ? { type: 'libre' } : { type: 'invitee', invitation: suivie }
    }),
  ]
}

/** L'invitation qui occupe une place, s'il y en a une. */
export const invitationSuivie = (places: readonly Place[]): Invitation | undefined =>
  places.find((place) => place.type === 'invitee')?.invitation

/**
 * La couleur d'une place : celle que le membre a choisie (spec « Foyer et réglages », § 8 : elle change son avatar partout) ; pour
 * l'invitée, la première libre, celle qu'elle recevra en arrivant (R-C9). Une place libre n'en a pas.
 */
export function couleurDeLaPlace(place: Place, foyer: Foyer): MemberTone | undefined {
  if (place.type === 'libre') return undefined
  if (place.type === 'membre') return memberTone(place.membre.color_slot)
  return MEMBER_TONES.find((_, rang) => !foyer.members.some((membre) => membre.color_slot === rang + 1)) ?? MEMBER_TONES[0]
}
