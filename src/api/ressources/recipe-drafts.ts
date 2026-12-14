import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components as inventionComponents } from '../recipe-invention-schema'
import type { components, paths } from '../schema'

/*
 * Ajouter une recette (spec du monde Cuisiner, § 8) : la lire d'un texte, d'une page ou de photos, l'inventer ou l'écrire soi-même,
 * dans un brouillon gardé par le serveur. Le chargeur du récapitulatif lit ce module, qui entre donc au paquet de démarrage : les écritures, que
 * seul l'écran d'ajout tire, sont dans `recipe-readings.ts`.
 */
type Schemas = components['schemas']

type PinnedDraft = paths['/api/v1/recipe-drafts/{id}']['get']['responses'][200]['content']['application/json']
// Un brouillon inventé échoue aussi pour les raisons d'une invention (`not_held`, `declined`), pas encore dans le contrat épinglé.
type FailedDraft = inventionComponents['schemas']['FailedDraft']
export type Draft = Exclude<PinnedDraft, Schemas['FailedDraft']> | FailedDraft
export type ReadyDraft = Schemas['ReadyDraft']
export type DraftIngredient = Schemas['DraftIngredient']
export type DraftStep = Schemas['DraftStep']
export type DraftSource = Draft['source']
export type DraftFailure = FailedDraft['reason']
export type Scope = inventionComponents['schemas']['Scope']
export type Invention = inventionComponents['schemas']['RecipeInvention']
export type IngredientFood = Schemas['IngredientFood']
export type DraftQuestion = ReadyDraft['questions'][number]
export type DraftAnswer = Schemas['DraftAnswer']['answer']
export type CheckCode = Schemas['CheckCode']
export type Container = Schemas['Container']
export type DraftEdit = Schemas['DraftEdit']
export type IngredientEdit = Schemas['IngredientEdit']
export type StepEdit = Schemas['StepEdit']
/** Les pages d'une même recette, dans l'ordre, déjà réduites sur l'appareil. */
export interface PhotoReading {
  id: string
  kind: 'photo'
  photos: readonly Blob[]
}
export type Reading = Schemas['TextReading'] | Schemas['LinkReading'] | PhotoReading

/** Les bornes d'un texte à lire, comme l'API les pose : plus court, ce n'est pas une recette ; plus long, elle ne le lit pas. */
export const TEXT_MIN = 40
export const TEXT_MAX = 24_000
export const URL_MAX = 2048
/** Ce que l'API lit en une fois : 3 photos (4 Mio chacune au plus), et 8 Mio pour tout le formulaire, dont 64 Kio laissés à ses en-têtes. */
export const PHOTOS_MAX = 3
export const PHOTOS_MAX_BYTES = 8 * 1024 * 1024 - 64 * 1024
/** Les bornes d'un brouillon corrigé, comme l'API les pose. */
export const TITLE_MAX = 120
export const LINE_MAX = 200
export const UNIT_MAX = 30
export const STEP_MAX = 600
export const INGREDIENTS_MAX = 60
export const STEPS_MAX = 40
export const WISH_MAX = 300
export const EXCLUDED_TITLES_MAX = 10

// La lecture tourne sur le serveur (« Je lis… ») : l'écran la relit jusqu'à son issue.
const READING_POLL_MS = 2000

export const draftOptions = (id: string) =>
  queryOptions({
    queryKey: ['recettes', 'brouillon', id],
    queryFn: ({ signal }): Promise<Draft> => lit(client.GET('/api/v1/recipe-drafts/{id}', { params: { path: { id } }, signal })),
    refetchInterval: (query) => (query.state.data?.state === 'reading' ? READING_POLL_MS : false),
  })
