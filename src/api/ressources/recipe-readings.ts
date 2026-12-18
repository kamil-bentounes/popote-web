import { lit } from '../appel'
import { client, creeClient } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { DraftAnswer, DraftEdit, Invention, PhotoReading, Reading, SplitMode } from './recipe-drafts'

// Une lecture, une invention ou un ajustement attend le modèle en une seule requête : l'API la borne à 75 s, le relais l'attend 90 s,
// l'écran un peu plus.
const readingClient = creeClient({ delaiMs: 95_000 })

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
      ? readingClient.POST('/api/v1/recipe-readings', {
          body: { id: reading.id, photo: [] },
          bodySerializer: () => photoForm(reading),
        })
      : readingClient.POST('/api/v1/recipe-readings', { body: reading }),
  )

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

/**
 * « Garder la recette », sur la version lue ; `force` : « Garder quand même », les questions restantes marquées sur la fiche ;
 * `asNew` : une correction dont la recette a été supprimée entre-temps devient une nouvelle recette.
 */
export const keepDraft = (id: string, version: number, force: boolean, asNew: boolean, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/recipe-drafts/{id}/keeps', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { force, as_new: asNew },
    }),
  )

/**
 * Garde ensemble (`together`) ou sépare (`apart`) les recettes que le texte lu contient (spec § 8.4), à la `version` lue. Séparées,
 * le brouillon garde la première et l'API rend, à sa suite, un brouillon par autre recette, dans l'ordre du texte.
 */
export const splitDraft = (id: string, version: number, mode: SplitMode, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/recipe-drafts/{id}/splits', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version), 'Idempotency-Key': key } },
      body: { mode },
    }),
  )

/**
 * Invente une recette de 4 parts pour l'envie (spec § 8.5), dans le brouillon `id` tiré par l'écran ; le rejouer rend le même
 * brouillon sans réinventer. « Autre idée » : la même envie sous un autre `id`, sans les titres déjà proposés.
 */
export const inventRecipe = (invention: Invention) => lit(readingClient.POST('/api/v1/recipe-inventions', { body: invention }))

/**
 * Réécrit en une phrase la recette du brouillon prêt, à la `version` lue : une recette inventée s'ajuste (« Sans crème », § 8.5), une
 * recette lue ou écrite se corrige (« Tu as coupé l'étape 3 en deux », § 8.4). `adjustmentId`, un par phrase, rejoue la même réponse
 * sans redemander le modèle ; elle dit ce qui a changé.
 */
export const adjustDraft = (id: string, version: number, adjustmentId: string, phrase: string) =>
  lit(
    readingClient.POST('/api/v1/recipe-drafts/{id}/adjustments', {
      params: { path: { id }, header: { 'If-Match': ifMatch(version) } },
      body: { id: adjustmentId, phrase },
    }),
  )
