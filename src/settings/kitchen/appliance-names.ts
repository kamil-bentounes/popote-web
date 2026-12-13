import { settings } from '../../textes/settings'

const NAMES = settings.kitchen.appliances.names
const ORDER = Object.keys(NAMES)

/** Le nom d'un appareil du catalogue de l'API ; un code inconnu du front se montre tel quel. */
export const applianceName = (code: string) => NAMES[code] ?? code

/** Le rang d'un appareil dans l'ordre de la spec ; un code inconnu vient après eux. */
export const applianceRank = (code: string) => (ORDER.includes(code) ? ORDER.indexOf(code) : ORDER.length)
