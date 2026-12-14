import { lit } from '../appel'
import { client, creeClient } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { DraftAnswer, DraftEdit, Reading } from './recipe-drafts'

// Une lecture attend le modèle en une seule requête : l'API la borne à 75 s, le relais l'attend 90 s, l'écran un peu plus.
const readingClient = creeClient({ delaiMs: 95_000 })

/**
 * Lit un texte collé, une dictée ou une page dans le brouillon `id`, tiré par l'écran : rejouer le même `id` rend le brouillon déjà
 * lu sans relire (ni reprendre un usage du mois), et relit un brouillon dont la lecture a échoué.
 */
export const readRecipe = (reading: Reading) => lit(readingClient.POST('/api/v1/recipe-readings', { body: reading }))

/** « L'écrire moi-même » : un brouillon vide, sans modèle ni quota. Sa clé rejoue la même ouverture. */
export const openManualDraft = (id: string, key: CleIdempotence) =>
  lit(client.PUT('/api/v1/recipe-drafts/{id}', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body: {} }))

const ifMatch = (version: number) => `"v${version}"`

/** Corrige le brouillon lu (spec § 8.4) : `edit` le porte entier, et ce qui n'y est plus est retiré. */
export const editDraft = (id: string, version: number, edit: DraftEdit, key: CleIdempotence) =>
  lit(
    client.PUT('/api/v1/recipe-drafts/{id}', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: edit,
    }),
  )

/** Répond à la première question du brouillon ; le brouillon relu montre la suivante. */
export const answerQuestion = (id: string, questionId: string, answer: DraftAnswer, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/recipe-drafts/{id}/answers', {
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
    client.POST('/api/v1/recipes/{id}/corrections', {
      params: { path: { id: recipeId }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { id: draftId },
    }),
  )

/** « Garder la recette », sur la version lue ; `force` : « Garder quand même », les questions restantes marquées sur la fiche. */
export const keepDraft = (id: string, version: number, force: boolean, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/recipe-drafts/{id}/keeps', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { force },
    }),
  )
