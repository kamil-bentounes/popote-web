import { queryOptions } from '@tanstack/react-query'
import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client, creeClient } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { components, paths } from '../recipe-draft-schema'
import type { paths as photoPaths } from '../recipe-photo-schema'

/*
 * Ajouter une recette (spec du monde Cuisiner, § 8) : la lire d'un texte ou d'une page, l'inventer ou l'écrire soi-même, dans un brouillon
 * gardé par le serveur. Ces routes ont leurs types dans `recipe-draft-schema.d.ts` et passent par `draftClient` : elles ne sont pas
 * encore dans le contrat épinglé, ni donc dans `routes-protegees.ts` (une `401` n'y ouvre pas « session expirée »). Ce transtypage
 * disparaît au `contrat:sync` qui les apporte.
 */
const draftClient = client as unknown as Client<paths>
// Une lecture attend le modèle en une seule requête : l'API la borne à 75 s, le relais l'attend 90 s, l'écran un peu plus.
const readingClient = creeClient({ delaiMs: 95_000 }) as unknown as Client<paths>
// La lecture en photos (popote-api #1006) a ses types dans `recipe-photo-schema.d.ts` : elle n'est pas encore dans le contrat épinglé.
const photoReadingClient = readingClient as unknown as Client<photoPaths>
type Schemas = components['schemas']

export type Draft = paths['/api/v1/recipe-drafts/{id}']['get']['responses'][200]['content']['application/json']
export type ReadyDraft = Schemas['ReadyDraft']
export type DraftIngredient = Schemas['DraftIngredient']
export type DraftStep = Schemas['DraftStep']
export type DraftSource = Draft['source']
export type DraftFailure = Schemas['FailedDraft']['reason']
/** Les pages d'une même recette, dans l'ordre, déjà réduites sur l'appareil. */
export interface PhotoReading {
  id: string
  kind: 'photo'
  photos: readonly Blob[]
}
export type Reading = Schemas['TextReading'] | Schemas['LinkReading'] | PhotoReading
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

/** Ce que l'API lit en une fois : 3 photos (4 Mio chacune au plus), et 8 Mio pour tout le formulaire, dont 64 Kio laissés à ses en-têtes. */
export const PHOTOS_MAX = 3
export const PHOTOS_MAX_BYTES = 8 * 1024 * 1024 - 64 * 1024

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
    queryFn: ({ signal }) => lit(draftClient.GET('/api/v1/recipe-drafts/{id}', { params: { path: { id } }, signal })),
    refetchInterval: (query) => (query.state.data?.state === 'reading' ? READING_POLL_MS : false),
  })

/** Le formulaire d'une lecture en photos : l'identifiant du brouillon, puis les pages dans l'ordre. */
function photoForm({ id, photos }: PhotoReading): FormData {
  const form = new FormData()
  form.append('id', id)
  for (const photo of photos) form.append('photo', photo, 'page.jpg')
  return form
}

/**
 * Lit un texte collé, une dictée, une page ou des photos dans le brouillon `id`, tiré par l'écran : rejouer le même `id` rend le
 * brouillon déjà lu sans relire (ni reprendre un usage du mois), et relit un brouillon dont la lecture a échoué. Les photos partent
 * en formulaire, dont le navigateur pose la frontière (`multipart/form-data`) : le client généré ne sait typer que le corps JSON
 * d'une route qui prend les deux, `body` n'est là que pour lui.
 */
export const readRecipe = (reading: Reading) =>
  lit(
    reading.kind === 'photo'
      ? photoReadingClient.POST('/api/v1/recipe-readings', {
          body: { id: reading.id, photo: [] },
          bodySerializer: () => photoForm(reading),
        })
      : readingClient.POST('/api/v1/recipe-readings', { body: reading }),
  )

/** « L'écrire moi-même » : un brouillon vide, sans modèle ni quota. Sa clé rejoue la même ouverture. */
export const openManualDraft = (id: string, key: CleIdempotence) =>
  lit(draftClient.PUT('/api/v1/recipe-drafts/{id}', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body: {} }))

const ifMatch = (version: number) => `"v${version}"`

/** Corrige le brouillon lu (spec § 8.4) : `edit` le porte entier, et ce qui n'y est plus est retiré. */
export const editDraft = (id: string, version: number, edit: DraftEdit, key: CleIdempotence) =>
  lit(
    draftClient.PUT('/api/v1/recipe-drafts/{id}', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: edit,
    }),
  )

/** Répond à la première question du brouillon ; le brouillon relu montre la suivante. */
export const answerQuestion = (id: string, questionId: string, answer: DraftAnswer, key: CleIdempotence) =>
  lit(
    draftClient.POST('/api/v1/recipe-drafts/{id}/answers', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: { question_id: questionId, answer },
    }),
  )

/**
 * « Corriger » depuis la fiche (spec § 8.4) : ouvre le brouillon `draftId`, tiré par l'écran, prérempli de la recette à la `version`
 * lue. Rejouer le même envoi rend le même brouillon.
 */
export const openCorrection = (recipeId: string, version: number, draftId: string, key: CleIdempotence) =>
  lit(
    draftClient.POST('/api/v1/recipes/{id}/corrections', {
      params: { path: { id: recipeId }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { id: draftId },
    }),
  )

/** « Garder la recette », sur la version lue ; `force` : « Garder quand même », les questions restantes marquées sur la fiche. */
export const keepDraft = (id: string, version: number, force: boolean, key: CleIdempotence) =>
  lit(
    draftClient.POST('/api/v1/recipe-drafts/{id}/keeps', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { force },
    }),
  )

/**
 * Invente une recette de 4 parts pour l'envie (spec § 8.5), dans le brouillon `id` tiré par l'écran ; le rejouer rend le même
 * brouillon sans réinventer. « Autre idée » : la même envie sous un autre `id`, sans les titres déjà proposés.
 */
export const inventRecipe = (invention: Invention) => lit(readingClient.POST('/api/v1/recipe-inventions', { body: invention }))

/**
 * Ajuste en une phrase (« Sans crème ») la recette inventée, à la `version` lue. `adjustmentId`, un par ajustement, rejoue la même
 * réponse sans réinventer.
 */
export const adjustDraft = (id: string, version: number, adjustmentId: string, phrase: string) =>
  lit(
    readingClient.POST('/api/v1/recipe-drafts/{id}/adjustments', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version) } },
      body: { id: adjustmentId, phrase },
    }),
  )
