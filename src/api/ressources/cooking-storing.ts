import { queryOptions } from '@tanstack/react-query'
import { lit } from '../appel'
import { client } from '../client'
import { estRefus } from '../erreurs'
import type { CleIdempotence } from '../idempotence'
import type { components } from '../schema'

/*
 * Ranger une session dressée (spec du monde Cuisiner, § 12.2 à § 12.5) : où va chaque barquette, « Tout ranger » en une écriture, et
 * la carte de la fin : le pouce, la cuisson à allonger.
 */
type Schemas = components['schemas']
export type StoragePreview = Schemas['StoragePreview']
export type StoragePlacement = Schemas['StoragePlacement']
type PantryCorrection = Schemas['PantryCorrection']
export type Thumb = Schemas['ThumbRequest']
export type DurationProposal = Schemas['DurationProposal']
type DurationAnswer = Schemas['DurationDecisionRequest']
export type DurationDecision = Schemas['DurationDecision']

/** « Cuit le » : aujourd'hui, ou jusqu'à trois jours en arrière, selon l'API. */
export const COOKED_ON_DAYS_BACK = 3

/** Un plat sans poids attend la balance (`409 pesee_requise`) : rien ne se range avant. */
export const WEIGHING_NEEDED = 'weighing_needed'

/** « Cuit le » n'est plus dans les bornes (`422 cuit_le_invalide`) : minuit est passé depuis le choix. */
export const COOKED_ON_INVALID = 'cooked_on_invalid'

/**
 * Où ranger chaque barquette du dressage lu à `version`, cuite le `cookedOn` (aujourd'hui, pour l'API, quand il est nul) : les places
 * posées, sinon celles que Popote propose. Sous la clé de la session : la relire après une écriture relit aussi la proposition ; la
 * version du dressage dans la clé la fait relire quand l'autre téléphone le change, la version d'avant restant à l'écran, du même jour,
 * le temps de la lire.
 */
export const storagePreviewOptions = (id: string, version: number, cookedOn: string | null) =>
  queryOptions({
    queryKey: ['cuisiner', 'session', id, 'rangement', version, cookedOn],
    queryFn: async ({ signal }) => {
      try {
        return await lit(
          client.GET('/api/v1/cooking-sessions/{id}/storage-preview', {
            params: { path: { id }, query: cookedOn === null ? {} : { cooked_on: cookedOn } },
            signal,
          }),
        )
      } catch (error) {
        if (estRefus(error, 409, 'pesee_requise')) return WEIGHING_NEEDED
        if (estRefus(error, 422, 'cuit_le_invalide')) return COOKED_ON_INVALID
        throw error
      }
    },
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[5] === cookedOn ? previous : undefined,
    staleTime: 0,
  })

export interface Storage {
  /** Tirée une fois par « Tout ranger » : un renvoi après une réponse perdue rend les mêmes barquettes. */
  storageKey: string
  dressingVersion: number
  cookedOn: string
  placements: readonly StoragePlacement[]
  corrections: readonly PantryCorrection[]
  /** Faux : « Ne touche pas au placard ». */
  touchPantry: boolean
}

/** « Tout ranger » en cours sur cette session : la session relue rangée entre-temps est la sienne. */
export const storingKey = (id: string) => ['cuisiner', 'session', id, 'tout-ranger']

/** Ce qu'un autre « Tout ranger » a rangé, et qui (nul : soi, d'un autre appareil, ou inconnu). */
export type StoredBefore = Schemas['DressingStored']

/** Le dressage a changé depuis sa lecture (`409 dressage_change`) : rien n'est rangé, l'écran le relit. */
export const DRESSING_CHANGED = 'dressing_changed'

/**
 * Un jeton au congélateur alors que la session a cuit il y a plus de deux jours (`422 congeler_trop_tard`) : minuit est passé depuis la
 * lecture. Rien n'est rangé ; relue, la proposition met tout au frigo.
 */
export const FREEZE_TOO_LATE = 'freeze_too_late'

/** Le placard a baissé sous une correction depuis sa lecture (`422 correction_au_dela_du_placard`) : rien n'est rangé, la carte se relit. */
export const PANTRY_CHANGED = 'pantry_changed'

// Un plat qui attend la balance se voit, lui aussi, à la relecture du dressage.
const CHANGED = ['dressage_change', 'pesee_requise']

/** « Tout ranger » refusé sur un dressage changé : `changedBy`, le prénom de l'autre qui l'a changé, quand l'API le dit. */
export interface DressingChanged {
  changedBy: string | null
}

/** « Tout ranger » refusé parce qu'un autre l'a fait avant (`409 session_deja_rangee`) : ce qu'il a rangé. */
export interface StoredElsewhere {
  storedBefore: StoredBefore
}

/**
 * « Tout ranger » : chaque barquette, au frigo ou au congélateur, et le placard, en une écriture, toutes ou aucune. Rend les barquettes
 * rangées, les mêmes quand ce rangement l'était déjà (une réponse perdue) ; `storedBefore` quand un autre « Tout ranger » est passé
 * avant (`409 session_deja_rangee`) : rien de celui-ci n'est rangé. `DressingChanged` quand l'écran n'était plus à jour,
 * `PANTRY_CHANGED` quand le placard non plus, `COOKED_ON_INVALID` quand « Cuit le » est sorti des bornes, `FREEZE_TOO_LATE` quand il
 * est devenu trop tard pour congeler.
 */
export async function storeAll(
  id: string,
  storage: Storage,
  key: CleIdempotence,
): Promise<
  Schemas['Stored'] | StoredElsewhere | DressingChanged | typeof PANTRY_CHANGED | typeof COOKED_ON_INVALID | typeof FREEZE_TOO_LATE
> {
  const answer = client.POST('/api/v1/cooking-sessions/{id}/storages', {
    params: { path: { id }, header: { 'Idempotency-Key': key } },
    body: {
      key: storage.storageKey,
      dressing_version: storage.dressingVersion,
      cooked_on: storage.cookedOn,
      placements: [...storage.placements],
      pantry_corrections: [...storage.corrections],
      touch_pantry: storage.touchPantry,
    },
  })
  try {
    return await lit(answer)
  } catch (error) {
    if (estRefus(error, 409, 'session_deja_rangee')) {
      const storedBefore = storedOf((await answer).error)
      if (storedBefore !== null) return { storedBefore } satisfies StoredElsewhere
    }
    if (estRefus(error, 409, 'dressage_change')) return { changedBy: error.changedBy ?? null } satisfies DressingChanged
    if (estRefus(error, 409, 'pesee_requise')) return { changedBy: null } satisfies DressingChanged
    if (estRefus(error, 422, 'cuit_le_invalide')) return COOKED_ON_INVALID
    if (estRefus(error, 422, 'congeler_trop_tard')) return FREEZE_TOO_LATE
    if (estRefus(error, 422, 'correction_au_dela_du_placard')) return PANTRY_CHANGED
    throw error
  }
}

/** Le `stored` du refus, s'il a la forme du contrat : sans lui, le refus remonte comme un autre. */
function storedOf(body: unknown): StoredBefore | null {
  const stored = typeof body === 'object' && body !== null && 'stored' in body ? body.stored : undefined
  if (typeof stored !== 'object' || stored === null) return null
  const { portions, cooked_on, stored_by } = stored as Record<string, unknown>
  if (typeof portions !== 'number' || typeof cooked_on !== 'string' || !(typeof stored_by === 'string' || stored_by === null)) return null
  return { portions, cooked_on, stored_by }
}

/**
 * Pose où ranger chaque barquette, sur la version lue du dressage, qu'elle avance : l'autre téléphone lit ces places, et son « Tout
 * ranger » d'avant est refusé. Rend la version à jour, ou `DRESSING_CHANGED` quand l'autre a changé le dressage entre-temps.
 */
export async function placeContainers(id: string, version: number, placements: readonly StoragePlacement[], key: CleIdempotence) {
  try {
    return await lit(
      client.PUT('/api/v1/cooking-sessions/{id}/storage-placements', {
        params: { path: { id }, header: { 'If-Match': `"v${version}"`, 'Idempotency-Key': key } },
        body: { placements: [...placements] },
      }),
    )
  } catch (error) {
    if (estRefus(error, 412, 'precondition_echouee') || CHANGED.some((code) => estRefus(error, 409, code))) return DRESSING_CHANGED
    throw error
  }
}

/**
 * Le pouce de la fin : levé, « On aime » ; baissé, « Plus jamais » (`reason: never`). Le même pouce redonné ne change rien. Rend la
 * préférence du foyer pour la recette après lui.
 */
export const giveThumb = (id: string, thumb: Thumb, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/thumbs', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: thumb,
    }),
  )

/**
 * « Oui » ou « Non » à une cuisson que le bilan propose d'allonger (§ 4.5). Rend la réponse que le foyer garde : la première, quand
 * l'autre a répondu avant (`outcome: already_done`).
 */
export const answerDurationProposal = (id: string, answer: DurationAnswer, key: CleIdempotence) =>
  lit(
    client.POST('/api/v1/cooking-sessions/{id}/duration-proposals', {
      params: { path: { id }, header: { 'Idempotency-Key': key } },
      body: answer,
    }),
  )
