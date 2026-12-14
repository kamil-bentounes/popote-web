import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import type { components as adjustmentComponents } from '../recipe-adjustment-schema'
import type { components, paths } from '../schema'

/*
 * Ajouter une recette (spec du monde Cuisiner, § 8) : la lire d'un texte ou d'une page, l'inventer ou l'écrire soi-même, dans un
 * brouillon gardé par le serveur. Le chargeur du récapitulatif lit ce module, qui entre donc au paquet de démarrage : les écritures, que
 * seul l'écran d'ajout tire, sont dans `recipe-readings.ts`.
 */
type Schemas = components['schemas']

export type Draft = paths['/api/v1/recipe-drafts/{id}']['get']['responses'][200]['content']['application/json']
export type ReadyDraft = Schemas['ReadyDraft']
export type DraftIngredient = Schemas['DraftIngredient']
export type DraftStep = Schemas['DraftStep']
export type DraftSource = Draft['source']
export type DraftFailure = Schemas['FailedDraft']['reason']
export type Reading = Schemas['TextReading'] | Schemas['LinkReading']
export type Scope = Schemas['Scope']
export type Invention = Schemas['RecipeInvention']
export type IngredientFood = Schemas['IngredientFood']
export type DraftQuestion = ReadyDraft['questions'][number]
export type DraftAnswer = Schemas['DraftAnswer']['answer']
export type CheckCode = Schemas['CheckCode']
export type Container = Schemas['Container']
export type DraftEdit = Schemas['DraftEdit']
export type IngredientEdit = Schemas['IngredientEdit']
export type StepEdit = Schemas['StepEdit']
/** Ce qu'un ajustement a changé : le titre, ou une ligne ajoutée, changée ou retirée. */
export type DraftChange = adjustmentComponents['schemas']['AdjustmentResult']['changes'][number]

/** Les bornes d'un texte à lire, comme l'API les pose : plus court, ce n'est pas une recette ; plus long, elle ne le lit pas. */
export const TEXT_MIN = 40
export const TEXT_MAX = 24_000
export const URL_MAX = 2048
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
    queryFn: ({ signal }) => lit(client.GET('/api/v1/recipe-drafts/{id}', { params: { path: { id } }, signal })),
    refetchInterval: (query) => (query.state.data?.state === 'reading' ? READING_POLL_MS : false),
  })
