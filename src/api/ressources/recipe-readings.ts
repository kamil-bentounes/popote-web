import { lit } from '../appel'
import { client, creeClient } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { Reading } from './recipe-drafts'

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
