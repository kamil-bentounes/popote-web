import type { Crew, CrewChange, CrewCookChange } from '../api/ressources/plan'

/** Quatre cuisiniers au plus (§ 10.1), un prénom de 40 caractères au plus, de 1 à 8 places par appareil (contrat de `PUT …/crew`). */
export const COOKS_MAX = 4
export const GUEST_NAME_MAX = 40
export const PLACES_MIN = 1
export const PLACES_MAX = 8

type GuestCook = Extract<CrewCookChange, { name: string }>

const isGuest = (cook: CrewCookChange): cook is GuestCook => 'name' in cook
const cookingMembers = (change: CrewChange) => new Set(change.cooks.flatMap((cook) => ('person_id' in cook ? [cook.person_id] : [])))

/**
 * Les cuisiniers dans l'ordre de l'écran, que l'API garde : les membres du foyer dans son ordre, puis les autres. Une personne partie du
 * foyer depuis la dernière session en sort : la poser serait refusé.
 */
function inScreenOrder(members: ReadonlySet<string>, guests: readonly GuestCook[], memberIds: readonly string[]): CrewCookChange[] {
  return [...memberIds.filter((personId) => members.has(personId)).map((personId) => ({ person_id: personId })), ...guests]
}

/** L'équipage tel qu'il se pose, d'après celui que l'API rend. */
export function changeOf(crew: Crew, memberIds: readonly string[]): CrewChange {
  const members = new Set(crew.cooks.flatMap((cook) => (cook.person_id === null ? [] : [cook.person_id])))
  const guests = crew.cooks.flatMap((cook) => (cook.person_id === null && cook.name !== null ? [{ name: cook.name }] : []))
  return {
    cooks: inScreenOrder(members, guests, memberIds),
    appliances: crew.appliances.map(({ code, places, available }) => ({ code, places, available })),
  }
}

export const sameChange = (one: CrewChange, other: CrewChange) => JSON.stringify(one) === JSON.stringify(other)

export const isCooking = (change: CrewChange, personId: string) => cookingMembers(change).has(personId)

export const guestsOf = (change: CrewChange): GuestCook[] => change.cooks.filter(isGuest)

/** Un prénom tel que l'API le compare (`public.nom_comparable`) : sans casse ni accents, apostrophes unifiées, blancs réduits. */
export const comparableName = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim()

/**
 * Un membre du foyer allumé ou éteint. Allumé, il prend la place de l'invité de son prénom, ajouté quand il ne cuisinait pas : l'API
 * refuserait deux fois le même prénom.
 */
export function toggleMember(change: CrewChange, member: { id: string; first_name: string | null }, memberIds: readonly string[]): CrewChange {
  const members = cookingMembers(change)
  const switchedOn = !members.delete(member.id)
  const name = switchedOn && member.first_name ? comparableName(member.first_name) : null
  if (switchedOn) members.add(member.id)
  const guests = guestsOf(change).filter((guest) => comparableName(guest.name) !== name)
  return { ...change, cooks: inScreenOrder(members, guests, memberIds) }
}

/** Quelqu'un d'autre, un prénom sans compte, après les autres. */
export const addGuest = (change: CrewChange, name: string): CrewChange => ({ ...change, cooks: [...change.cooks, { name }] })

/** Éteint, quelqu'un d'autre quitte l'équipage ; `rank` est son rang parmi les autres. */
export function removeGuest(change: CrewChange, rank: number): CrewChange {
  const guest = guestsOf(change)[rank]
  return { ...change, cooks: change.cooks.filter((cook) => cook !== guest) }
}

export function setAppliance(change: CrewChange, code: string, update: { available?: boolean; places?: number }): CrewChange {
  return { ...change, appliances: change.appliances.map((appliance) => (appliance.code === code ? { ...appliance, ...update } : appliance)) }
}
