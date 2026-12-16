import type { components } from './schema'
import { titreDeStatut, erreurs as textes } from '../textes/erreurs'

export type ErreurDeChamp = components['schemas']['ErreurDeChamp']

const RETRY_APRES_MIN_S = 1
// L'API bloque certains codes jusqu'à 24 h : l'écran affiche le vrai temps, pas un plafond (amendement A1 du plan).
const RETRY_APRES_MAX_S = 86_400
const RETRY_APRES_REPLI_S = 10

const SECONDES_ENTIERES = /^\d+$/
// Seule la forme actuelle d'une date HTTP (IMF-fixdate, RFC 9110 § 5.6.7) : `Date.parse` lirait « May 5 » ou « -5 », et une date
// sans fuseau (asctime) en heure locale. L'API ne pose que des secondes ; la date est une tolérance.
const DATE_HTTP = /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/

function borne(secondes: number): number {
  return Math.min(Math.max(Math.ceil(secondes), RETRY_APRES_MIN_S), RETRY_APRES_MAX_S)
}

/** `undefined` : en-tête absent ou illisible. L'API ne pose que des secondes entières ; la date HTTP est tolérée. */
export function lisRetryApres(valeur: string | null, maintenant: () => number = Date.now): number | undefined {
  const texte = valeur?.trim()
  if (!texte) return undefined
  if (SECONDES_ENTIERES.test(texte)) return borne(Number(texte))
  if (!DATE_HTTP.test(texte)) return undefined
  const echeance = Date.parse(texte)
  return Number.isNaN(echeance) ? undefined : borne((echeance - maintenant()) / 1000)
}

/** Une `429` attend toujours un temps : celui de l'API, sinon 10 s. */
export function retryApresDeLimite(response: Response, maintenant?: () => number): number {
  return lisRetryApres(response.headers.get('Retry-After'), maintenant) ?? RETRY_APRES_REPLI_S
}

/** Une session qui courait le jour d'un achat : le `409 session_a_preciser` d'un rattachement demande laquelle il a payée. */
export interface SessionToChoose {
  id: string
  day: string
}

export type DonneesErreurApi = {
  status: number
  title: string
  type?: string
  code?: string
  detail?: string
  instance?: string
  errors?: readonly ErreurDeChamp[]
  retryApresS?: number
  hostFirstName?: string
  changedBy?: string
  neededByRecipes?: readonly string[]
  existingId?: string
  why?: string
  food?: string
  sessionsToChoose?: readonly SessionToChoose[]
}

/**
 * Une réponse d'erreur de l'API. L'écran choisit son texte d'après `type`, puis la classe de statut ; `detail` et `message`
 * ne sont jamais affichés (amendement A2 du plan), `instance` est la référence qu'on donne à la personne.
 */
export class ErreurApi extends Error {
  override readonly name: string = 'ErreurApi'
  readonly status: number
  readonly title: string
  readonly type?: string
  readonly code?: string
  readonly detail?: string
  readonly instance?: string
  readonly errors?: readonly ErreurDeChamp[]
  readonly retryApresS?: number
  /** Le prénom de l'hôte, que l'API joint au `410 invitation_expiree` d'un lien d'invitation : la personne sait qui prévenir. */
  readonly hostFirstName?: string
  /** Le prénom de l'autre qui vient de changer le dressage, que l'API joint au `409 dressage_change` de « Tout ranger ». */
  readonly changedBy?: string
  /** Les recettes des étapes qui attendent l'étape qu'un `409 etape_non_passable` refuse de passer (« la sauce en a besoin »). */
  readonly neededByRecipes?: readonly string[]
  /**
   * L'identifiant de ce qui existe déjà, que l'API joint à un `409` : le menu déjà ouvert du foyer (`session_au_menu_existe`, `id`), la
   * copie du foyer d'une recette du catalogue déjà corrigée (`recette_deja_remplacee`, `recipe_id`).
   */
  readonly existingId?: string
  /**
   * Pourquoi une invention ne tient pas (`409 invention_non_tenue`) : un aliment à acheter, une allergie, de la viande pour un foyer
   * végétarien, une recette incomplète…
   */
  readonly why?: string
  /**
   * Le nom de l'aliment en cause qu'un `409 invention_non_tenue` joint (celui qu'il faudrait acheter, celui d'une allergie, la viande
   * ou le poisson).
   */
  readonly food?: string
  /** Les sessions entre lesquelles choisir, que l'API joint au `409 session_a_preciser` d'un rattachement d'achat. */
  readonly sessionsToChoose?: readonly SessionToChoose[]

  constructor(donnees: DonneesErreurApi, options?: { cause: unknown }) {
    super(`HTTP ${donnees.status}${donnees.code ? ` ${donnees.code}` : ''}`, options)
    this.status = donnees.status
    this.title = donnees.title
    this.type = donnees.type
    this.code = donnees.code
    this.detail = donnees.detail
    this.instance = donnees.instance
    this.errors = donnees.errors
    this.retryApresS = donnees.retryApresS
    this.hostFirstName = donnees.hostFirstName
    this.changedBy = donnees.changedBy
    this.neededByRecipes = donnees.neededByRecipes
    this.existingId = donnees.existingId
    this.why = donnees.why
    this.food = donnees.food
    this.sessionsToChoose = donnees.sessionsToChoose
  }
}

export class TropDeDemandes extends ErreurApi {
  override readonly name: string = 'TropDeDemandes'
  declare readonly retryApresS: number

  constructor(donnees: DonneesErreurApi & { retryApresS: number }) {
    super(donnees)
  }
}

/** Vrai pour le refus que l'API désigne par ce statut et ce code. */
export const estRefus = (cause: unknown, statut: number, code: string): cause is ErreurApi =>
  cause instanceof ErreurApi && cause.status === statut && cause.code === code

/** Pas de réponse : le réseau est coupé, ou le délai est dépassé. La cause d'origine reste attachée. */
export class ErreurReseau extends Error {
  override readonly name: string = 'ErreurReseau'
  readonly nature: 'coupure' | 'delai'

  constructor(nature: 'coupure' | 'delai', options: { cause: unknown }) {
    super(nature === 'delai' ? textes.delai : textes.reseau, options)
    this.nature = nature
  }
}

const CODE = /^[a-z0-9_]{1,100}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** La forme d'un identifiant de requête (`instance`) : ce qu'on peut communiquer sans rien révéler. */
export const REFERENCE = /^[\w:.-]{1,100}$/
const TEXTE_MAX = 300

const estObjet = (valeur: unknown): valeur is Record<string, unknown> =>
  typeof valeur === 'object' && valeur !== null && !Array.isArray(valeur)

const texteBorne = (valeur: unknown, max = TEXTE_MAX): string | undefined =>
  typeof valeur === 'string' && valeur.length > 0 && valeur.length <= max ? valeur : undefined

const motif = (valeur: unknown, forme: RegExp): string | undefined => {
  const texte = texteBorne(valeur)
  return texte !== undefined && forme.test(texte) ? texte : undefined
}

function lisErreursDeChamp(valeur: unknown): ErreurDeChamp[] | undefined {
  if (!Array.isArray(valeur)) return undefined
  return valeur.slice(0, 100).flatMap((entree: unknown) => {
    if (!estObjet(entree)) return []
    const message = texteBorne(entree.message, 1000)
    if (message === undefined) return []
    const [nom, lieu] = estObjet(entree.parameter) ? [texteBorne(entree.parameter.name), texteBorne(entree.parameter.in)] : []
    const champ: ErreurDeChamp = {
      message,
      // La racine du corps s'écrit `""` (RFC 6901) : une chaîne vide est un pointeur, non l'absence de pointeur.
      pointer: typeof entree.pointer === 'string' && entree.pointer.length <= TEXTE_MAX ? entree.pointer : null,
      parameter: nom !== undefined && lieu !== undefined ? { name: nom, in: lieu } : null,
    }
    return [champ]
  })
}

/** Les recettes des étapes `needed_by`, chacune une fois, dans l'ordre où elles viennent. */
function lisRecettesEnAttente(valeur: unknown): string[] | undefined {
  if (!Array.isArray(valeur)) return undefined
  const recettes = valeur
    .slice(0, 100)
    .flatMap((etape: unknown) => (estObjet(etape) && Array.isArray(etape.recipe_ids) ? etape.recipe_ids.slice(0, 100) : []))
    .flatMap((recette: unknown) => texteBorne(recette, 100) ?? [])
  return [...new Set(recettes)]
}

const lisNomDAliment = (valeur: unknown): string | undefined => (estObjet(valeur) ? texteBorne(valeur.name, 200) : undefined)
const JOUR = /^\d{4}-\d{2}-\d{2}$/

/** Les sessions `sessions` dont l'identifiant et le jour sont lisibles, chacune une fois. */
function lisSessionsAPreciser(valeur: unknown): SessionToChoose[] | undefined {
  if (!Array.isArray(valeur)) return undefined
  const vues = new Set<string>()
  return valeur.slice(0, 100).flatMap((entree: unknown) => {
    if (!estObjet(entree)) return []
    const id = texteBorne(entree.id, 100)
    const day = motif(entree.day, JOUR)
    if (id === undefined || day === undefined || vues.has(id)) return []
    vues.add(id)
    return [{ id, day }]
  })
}

const estProbleme = (response: Response) =>
  (response.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase() === 'application/problem+json'

/**
 * Traduit une réponse non réussie (le corps est celui qu'`openapi-fetch` a lu). Seul un `application/problem+json` objet est
 * repris, champ par champ ; tout autre corps (HTML d'un proxy, texte, vide) devient un titre générique du catalogue, sans
 * jamais garder le texte reçu.
 */
export function depuisReponse(response: Response, corps: unknown, maintenant?: () => number): ErreurApi {
  const status = response.status
  const probleme = estProbleme(response) && estObjet(corps) ? corps : undefined
  const donnees: DonneesErreurApi = {
    status,
    title: texteBorne(probleme?.title) ?? titreDeStatut(status),
    type: texteBorne(probleme?.type),
    code: motif(probleme?.code, CODE),
    detail: texteBorne(probleme?.detail, 1000),
    instance: motif(probleme?.instance, REFERENCE) ?? motif(response.headers.get('X-Request-Id'), REFERENCE),
    errors: lisErreursDeChamp(probleme?.errors),
    retryApresS: lisRetryApres(response.headers.get('Retry-After'), maintenant),
    hostFirstName: texteBorne(probleme?.host_first_name),
    changedBy: texteBorne(probleme?.changed_by),
    neededByRecipes: lisRecettesEnAttente(probleme?.needed_by),
    existingId: motif(probleme?.id, UUID) ?? motif(probleme?.recipe_id, UUID),
    why: motif(probleme?.why, CODE),
    food: lisNomDAliment(probleme?.food),
    sessionsToChoose: lisSessionsAPreciser(probleme?.sessions),
  }
  if (status === 429) return new TropDeDemandes({ ...donnees, retryApresS: retryApresDeLimite(response, maintenant) })
  return new ErreurApi(donnees)
}
