import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'
import { ErreurApi, ErreurReseau } from '../api/erreurs'
import {
  EXCLUDED_TITLES_MAX,
  WISH_MAX,
  type DraftFailure,
  type FoodToBuy,
  type Invention,
  type Scope,
} from '../api/ressources/recipe-drafts'
import { inventRecipe } from '../api/ressources/recipe-readings'
import { invention as texts, type Said } from '../textes/recipe-drafts'
import { commonFailure } from './commonFailure'

export interface InventionRequest {
  wish: string
  scope: Scope
  /** Les titres déjà proposés pour la même envie, que la nouvelle recette ne répète pas. */
  titles: string[]
}

/**
 * Ce que l'écran d'une recette inventée sait d'elle, et que son brouillon ne garde pas : la demande qui l'a inventée (pour « Autre
 * idée »), ce qu'il faut acheter et si les allergies du foyer sont connues, tels que l'API les a dits à la dernière invention ou au
 * dernier ajustement. Il voyage dans l'historique : une recette rouverte par son adresse ne connaît pas sa demande.
 */
export interface InventionMemory {
  request: InventionRequest | null
  toBuy: FoodToBuy[]
  allergiesUnknown: boolean
}

/**
 * La mémoire que l'historique rend. Celle d'un onglet ouvert avant que l'API ne donne le nom parlé des aliments ne l'a pas : elle
 * est oubliée, comme pour une recette rouverte par son adresse, plutôt que de faire tomber l'écran.
 */
export const recalled = (memory: InventionMemory | undefined) =>
  memory?.toBuy.every((food) => 'spoken_name' in food) === false ? undefined : memory

/**
 * Une envie ou une phrase d'ajustement telle qu'elle part : sans caractère de contrôle, que l'API refuse et que personne ne voit,
 * ses blancs resserrés.
 */
export const cleanSaying = (written: string) => written.replace(/[\p{Cc}\s]+/gu, ' ').trim()

/** Pourquoi une envie ou une phrase ne part pas : la personne la reprend avant tout envoi. */
export function sayingRefusal(saying: string, refusals: { empty: string; tooLong: string }): string | null {
  if (saying === '') return refusals.empty
  // En caractères, comme l'API les compte ; l'envie et la phrase ont la même borne.
  if (Array.from(saying).length > WISH_MAX) return refusals.tooLong
  return null
}

/** Les titres que la prochaine « Autre idée » ne répète pas : les derniers proposés, autant que l'API en prend. */
export const excluding = (titles: readonly string[], title: string | null) =>
  (title === null ? [...titles] : [...titles, title]).slice(-EXCLUDED_TITLES_MAX)

/**
 * L'issue est incertaine : la réponse s'est perdue (coupure, délai, passerelle) et l'invention a pu aboutir. Une panne que l'API dit
 * elle-même (`503 assistant_indisponible`, `503 pas_encore_possible`) laisse au contraire un brouillon `failed` : la redemander
 * sous le même identifiant le rendrait tel quel.
 */
const LEAVES_A_FAILED_DRAFT: ReadonlySet<string | undefined> = new Set(['assistant_indisponible', 'pas_encore_possible'])

export const isUncertain = (error: Error) =>
  error instanceof ErreurReseau || (error instanceof ErreurApi && error.status >= 500 && !LEAVES_A_FAILED_DRAFT.has(error.code))

const FAILURE_OF_CODE: Readonly<Record<string, DraftFailure>> = {
  invention_refusee: 'declined',
  recette_trop_grande: 'too_large',
  quota_cuisiner_epuise: 'quota_exhausted',
  limite_assistant: 'assistant_limited',
  assistant_indisponible: 'unavailable',
  pas_encore_possible: 'not_yet',
}

/** Pourquoi une invention ou un ajustement n'a pas abouti ; le périmètre précise l'aliment qui manque. */
export function inventionFailure(error: Error, scope: Scope | null): Said | string {
  if (error instanceof ErreurApi && error.status === 409 && error.code === 'invention_non_tenue')
    return texts.notHeld(error.why, error.food, scope)
  const reason = error instanceof ErreurApi && error.code !== undefined ? FAILURE_OF_CODE[error.code] : undefined
  if (reason !== undefined) return texts.failure(reason)
  if (isUncertain(error)) return texts.failure('unavailable')
  return commonFailure(error)
}

/**
 * L'identifiant qu'une invention ou un ajustement tire : le même pour la même demande après une issue incertaine, que l'API rejoue
 * alors sans réinventer ni reprendre un usage du mois ; un nouveau sinon, puisqu'un refus est définitif.
 */
export function useRetryIdentity() {
  const last = useRef<{ request: string; id: string; replayable: boolean } | null>(null)
  return {
    take: (request: unknown) => {
      const key = JSON.stringify(request)
      const previous = last.current
      const id = previous !== null && previous.replayable && previous.request === key ? previous.id : crypto.randomUUID()
      last.current = { request: key, id, replayable: false }
      return id
    },
    failed: (error: Error) => {
      if (last.current !== null) last.current.replayable = isUncertain(error)
    },
  }
}

export const inventionBody = (id: string, { wish, scope, titles }: InventionRequest): Invention =>
  titles.length === 0 ? { id, scope, wish } : { id, scope, wish, exclude_titles: titles }

/** Ce qu'une invention ou un ajustement dit de la recette : quoi acheter, et si les allergies du foyer étaient connues. */
export const answered = ({
  to_buy: toBuy,
  allergy_notice: notice,
}: {
  to_buy: FoodToBuy[]
  allergy_notice: 'unknown' | null
}): Pick<InventionMemory, 'toBuy' | 'allergiesUnknown'> => ({ toBuy, allergiesUnknown: notice === 'unknown' })

export const remembered = (request: InventionRequest, answer: Parameters<typeof answered>[0]): InventionMemory => ({
  request,
  ...answered(answer),
})

/**
 * Invente une recette pour une envie (spec § 8.5), puis ouvre son brouillon (`opened`). L'invention attend le modèle en une seule
 * requête ; un second appui pendant ce temps ne part pas.
 */
export function useInvention(opened: (draftId: string, memory: InventionMemory) => void) {
  const identity = useRetryIdentity()
  const pending = useRef(false)
  const mutation = useMutation({
    mutationFn: ({ id, request }: { id: string; request: InventionRequest }) => inventRecipe(inventionBody(id, request)),
    onSuccess: (result, { request }) => opened(result.draft_id, remembered(request, result)),
    onError: identity.failed,
    onSettled: () => {
      pending.current = false
    },
  })

  const invent = (request: InventionRequest) => {
    if (pending.current) return
    pending.current = true
    mutation.mutate({ id: identity.take(request), request })
  }

  const { error, variables } = mutation
  return {
    invent,
    busy: mutation.isPending,
    failure: error === null || variables === undefined ? null : inventionFailure(error, variables.request.scope),
  }
}
