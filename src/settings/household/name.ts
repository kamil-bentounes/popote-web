import type { Household } from '../../api/ressources/household-settings'
import { settings } from '../../textes/settings'

const MAX_LENGTH = 40
// La règle de l'API (`domain/household_name.py`) : ni caractère de contrôle, ni marque de sens d'écriture, ni espace invisible. Le
// drapeau `u` lit les code points : une demi-paire seule est refusée, un emoji entier passe.
// oxlint-disable-next-line no-control-regex -- ce sont précisément ces caractères qu'on refuse
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u2060\u200b-\u200f\u2028-\u202e\u2066-\u2069\ud800-\udfff\ufeff]/u
const LINK = /https?:|www\.|:\/\//i

/** Le nom tel que l'API le garderait (NFC, sans espace autour), ou `null` s'il serait refusé : la même règle, avant tout envoi. */
export function householdName(written: string): string | null {
  const name = written.normalize('NFC').trim()
  // En caractères, comme l'API, non en unités UTF-16 : un emoji compte pour un.
  const length = Array.from(name).length
  if (length < 1 || length > MAX_LENGTH || HIDDEN.test(name) || LINK.test(name)) return null
  return name
}

/** Le nom à montrer : celui qu'un membre a choisi, tel quel, sinon « Foyer » et les prénoms (§ 8). */
export function householdTitle(household: Household, myName: string): string {
  // `??` et non `!== null` : une API d'avant le nom choisi ne rend pas le champ, et le foyer garde alors son nom tiré des prénoms.
  if (household.custom_name != null) return household.custom_name
  const names = household.members.map((member) => member.first_name ?? (member.is_me ? myName : settings.unnamed))
  return settings.household(names.join(' et '))
}
