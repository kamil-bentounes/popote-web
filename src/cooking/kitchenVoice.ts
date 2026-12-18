import type { RecipeSheet } from '../api/ressources/recipes'

/**
 * Ce qu'une phrase demande à Popote en cuisine (spec du monde Cuisiner, § 11.5) : finir l'étape, la redire, une quantité, un minuteur,
 * le reste d'un minuteur, la pause, annuler le dernier « Fait ». Rien d'autre : ni arrêter la session, ni retirer une recette, ni
 * supprimer.
 */
export type VoiceRequest =
  | { kind: 'done' | 'repeat' | 'pause' | 'undo' }
  | { kind: 'quantity'; food: string }
  | { kind: 'timer'; minutes: number }
  /** `null` : le premier minuteur à finir, sans appareil nommé. */
  | { kind: 'time_left'; appliance: string | null }

const DONE = new Set(['c est fait', 'fait', 'c est fini', 'j ai fini'])
const REPEAT = new Set(['repete', 'redis', 'tu peux repeter', 'tu peux redire'])
const PAUSE = new Set(['pause', 'mets en pause', 'on fait une pause', 'fais une pause'])
const UNDO = new Set(['annule', 'annuler', 'annule ca'])

const QUANTITY = /^(?:il (?:me )?faut )?combien (?:de |d |du |des )(.+)$/
const TIME_LEFT = /^(?:il reste combien(?: de temps)?|combien de temps(?: il reste| reste t il)?|combien (?:il )?reste t il)( .*)?$/
const TIMER = /^(?:(?:mets|lance)(?: moi)? )?(?:un |une )?minuteur (?:de |d |pour )?(.+)$/

const NUMBERS: Readonly<Record<string, number>> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
  onze: 11,
  douze: 12,
  treize: 13,
  quatorze: 14,
  quinze: 15,
  seize: 16,
  vingt: 20,
  trente: 30,
  quarante: 40,
  cinquante: 50,
  soixante: 60,
}

/** Les mots qui nomment un appareil du catalogue, au singulier comme au pluriel. */
const APPLIANCE_WORDS: readonly (readonly [string, string])[] = [
  ['four', 'four'],
  ['plaque', 'plaques'],
  ['feu', 'plaques'],
  ['autocuiseur', 'autocuiseur'],
  ['cocotte minute', 'autocuiseur'],
  ['air fryer', 'air_fryer'],
  ['friteuse', 'air_fryer'],
  ['micro onde', 'micro_ondes'],
  ['robot', 'robot_cuiseur'],
  ['blender', 'blender'],
  ['batteur', 'batteur'],
]

/** En mains libres, seule une phrase qui commence par « Popote » s'adresse à elle (§ 11.5). */
export const addressesPopote = (heard: string) => /^popote\b/.test(normalized(heard))

/**
 * La phrase entendue, rapportée à la liste fixe, jamais à un modèle : en minuscules, sans accents ni ponctuation, sans « Popote » devant
 * ni « s'il te plaît » derrière. `null` : elle n'est pas dans la liste.
 */
export function understood(heard: string): VoiceRequest | null {
  const said = normalized(heard)
    .replace(/^popote\b ?/, '')
    .replace(/ ?\b(?:s il te plait|stp)$/, '')
  if (DONE.has(said)) return { kind: 'done' }
  if (REPEAT.has(said)) return { kind: 'repeat' }
  if (PAUSE.has(said)) return { kind: 'pause' }
  if (UNDO.has(said)) return { kind: 'undo' }
  const timeLeft = TIME_LEFT.exec(said)
  if (timeLeft !== null) return { kind: 'time_left', appliance: applianceIn(timeLeft[1] ?? '') }
  const quantity = QUANTITY.exec(said)
  if (quantity?.[1] !== undefined) return { kind: 'quantity', food: quantity[1] }
  const timer = TIMER.exec(said)
  const minutes = timer?.[1] === undefined ? null : minutesIn(timer[1])
  return minutes === null ? null : { kind: 'timer', minutes }
}

/**
 * La ligne de la fiche que nomme `food` (des mots déjà rapportés par `understood`) : son aliment, au singulier, ou son texte quand elle
 * n'en a pas ; d'abord le même nom, sinon un nom qui commence par ces mots (« bœuf » : « bœuf haché »).
 */
export function lineFor(food: string, lines: RecipeSheet['ingredients']) {
  const asked = singular(food)
  const named = lines.map((line) => ({ line, name: nameOf(line) }))
  return (named.find(({ name }) => name === asked) ?? named.find(({ name }) => name.startsWith(`${asked} `)))?.line
}

interface NamedLine {
  text: string
  unit: string | null
  food: { everyday_name: string } | null
}

/**
 * Les lignes de la fiche que nomme le texte d'une étape (« Émincer l'oignon. » : l'oignon) : son aliment, ou son texte sans sa quantité
 * quand elle n'en a pas, au singulier, en entier ou par son premier mot (« riz blanc » : « Rincer le riz »), sauf quand ce mot dit
 * de quoi est fait un produit (« olive noire » : pas « l'huile d'olive »).
 */
export function linesNamedIn<Line extends NamedLine>(text: string, lines: readonly Line[]): Line[] {
  const said = ` ${singular(normalized(text))} `
  return lines.filter((line) => {
    const name = nameOf(line)
    const [first = ''] = name.split(' ')
    return said.includes(` ${name} `) || (/^[a-z]{3,}$/.test(first) && namesAFood(said, first))
  })
}

/** Ce qu'on tire d'un aliment sans qu'il soit cet aliment : « huile d'olive », « vinaigre de cidre », « fond de veau ». */
const MADE_FROM = / (?:huile|vinaigre|lait|creme|beurre|bouillon|fond|sirop) de?$/

/** Le mot est dit au moins une fois pour lui-même, pas seulement pour dire de quoi est fait un produit. */
function namesAFood(said: string, word: string) {
  for (let at = said.indexOf(` ${word} `); at >= 0; at = said.indexOf(` ${word} `, at + 1)) {
    if (!MADE_FROM.test(said.slice(0, at))) return true
  }
  return false
}

/** Les lignes que nomme le texte d'une étape, ou toutes quand il n'en nomme aucune (une étape « Mélanger le tout. »). */
export function namedOrAll<Line extends NamedLine>(text: string | null, lines: readonly Line[]): readonly Line[] {
  const named = text === null ? [] : linesNamedIn(text, lines)
  return named.length > 0 ? named : lines
}

const nameOf = (line: NamedLine) => singular(line.food === null ? writtenName(line) : normalized(line.food.everyday_name))

/** Une ligne sans aliment reconnu comme la recette l'écrit, sans sa quantité ni son unité : « 80 g Artichauts marinés », « Artichauts marinés ». */
export function writtenLabel({ text, unit }: { text: string; unit: string | null }) {
  const unmeasured = text.replace(/^[\d\s.,/½¼¾⅓⅔]+/, '')
  const measure = unit === null ? null : `${unit.toLocaleLowerCase('fr')} `
  const named = measure !== null && unmeasured.toLocaleLowerCase('fr').startsWith(measure) ? unmeasured.slice(measure.length) : unmeasured
  return named.replace(/^(?:de |d['’]|du |des )/i, '') || text
}

/** Le texte d'une ligne sans aliment reconnu, sans sa quantité ni son unité : « 100 g de Laguiole AOP » se nomme « laguiole aop ». */
function writtenName({ text, unit }: NamedLine) {
  const written = normalized(text).replace(/^(?:\d+ )+/, '')
  const measure = unit === null ? null : `${normalized(unit)} `
  const named = measure !== null && written.startsWith(measure) ? written.slice(measure.length) : written
  return named.replace(/^(?:de|d|du|des) /, '')
}

function normalized(text: string) {
  return text
    .toLocaleLowerCase('fr')
    .replaceAll('œ', 'oe')
    .replaceAll('æ', 'ae')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const singular = (words: string) =>
  words
    .split(' ')
    .map((word) => (word.length > 3 ? word.replace(/[sx]$/, '') : word))
    .join(' ')

function applianceIn(words: string): string | null {
  const said = ` ${singular(words.trim())} `
  return APPLIANCE_WORDS.find(([word]) => said.includes(` ${word} `))?.[1] ?? null
}

/** « 8 minutes », « huit min », « 2 heures », « 1 h 30 », « une heure et demie » ; `null` pour une durée qui ne se lit pas. */
function minutesIn(duration: string): number | null {
  const match = /^(\S+) (?:minutes?|min|mn)$|^(\S+) (?:heures?|h)(?: et demie| (\S+)(?: minutes?| min)?)?$/.exec(duration)
  if (match === null) return null
  const [, minutes, hours, extra] = match
  const count = (word: string | undefined) => (word === undefined ? 0 : /^\d+$/.test(word) ? Number(word) : (NUMBERS[word] ?? NaN))
  const total = minutes !== undefined ? count(minutes) : count(hours) * 60 + (duration.endsWith(' et demie') ? 30 : count(extra))
  return Number.isNaN(total) ? null : total
}
