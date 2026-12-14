import type { Client } from 'openapi-fetch'
import { lit } from '../appel'
import { client, creeClient } from '../client'
import type { CleIdempotence } from '../idempotence'
import type { paths as photoPaths } from '../recipe-photo-schema'
import type { PhotoReading, Reading } from './recipe-drafts'

// Une lecture attend le modèle en une seule requête : l'API la borne à 75 s, le relais l'attend 90 s, l'écran un peu plus.
const readingClient = creeClient({ delaiMs: 95_000 })
// La lecture en photos (popote-api #1006) a ses types dans `recipe-photo-schema.d.ts` : elle n'est pas encore dans le contrat épinglé.
const photoReadingClient = readingClient as unknown as Client<photoPaths>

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
  lit(client.PUT('/api/v1/recipe-drafts/{id}', { params: { path: { id }, header: { 'Idempotency-Key': key } }, body: {} }))
