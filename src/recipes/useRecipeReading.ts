import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'
import { ErreurApi, ErreurReseau, estRefus } from '../api/erreurs'
import { nouvelleCle } from '../api/idempotence'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { TEXT_MAX, TEXT_MIN, URL_MAX, type DraftFailure, type Reading } from '../api/ressources/recipe-drafts'
import { openManualDraft, readRecipe } from '../api/ressources/recipe-readings'
import { addRecipe as texts, type Said } from '../textes/recipe-drafts'
import { commonFailure } from './commonFailure'
import { rememberDishPhoto } from './dishPhotoMemory'

export type ReadingRequest =
  { kind: 'text' | 'dictation'; text: string } | { kind: 'link'; url: string } | { kind: 'photo'; photos: readonly Blob[] }

/** Pourquoi un texte collé, ou dicté, ne part pas : la personne le reprend avant tout envoi. */
export function textRefusal(text: string, said: { tooShort: string; tooLong: string } = texts.text): string | null {
  // En caractères, comme l'API les compte : un emoji n'en vaut qu'un.
  const length = Array.from(text.trim()).length
  if (length < TEXT_MIN) return said.tooShort
  if (length > TEXT_MAX) return said.tooLong
  return null
}

const WRITTEN_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i
// Une adresse IP s'écrit, une fois lue par `URL`, en chiffres et points (IPv4) ou entre crochets (IPv6).
const IP_HOST = /^(?:[\d.]+|\[.*\])$/

/**
 * L'adresse que l'API acceptera de lire, ou `null` : une page en `https`, sur le port 443, sans identifiant, chez un nom de
 * domaine. Écrite sans schéma (« www.exemple.fr/… ») ou en `http`, elle est lue en `https`, comme le navigateur l'ouvrirait. Le
 * reste (adresses privées, redirections, `robots.txt`) est vérifié par l'API ; ce premier filtre épargne un aller-retour et dit
 * pourquoi tout de suite.
 */
export function readableAddress(written: string): string | null {
  const trimmed = written.trim()
  const completed = WRITTEN_SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`
  if (!URL.canParse(completed)) return null
  const address = new URL(completed)
  if (address.protocol === 'http:' && address.port === '') address.protocol = 'https:'
  if (address.protocol !== 'https:' || address.port !== '' || address.username !== '' || address.password !== '') return null
  if (!address.hostname.includes('.') || IP_HOST.test(address.hostname)) return null
  return address.href.length > URL_MAX ? null : address.href
}

// La raison d'un refus de lecture, comme le brouillon `failed` l'écrit.
const FAILURE_OF_CODE: Readonly<Record<string, DraftFailure>> = {
  lecture_illisible: 'illegible',
  recette_trop_grande: 'too_large',
  lien_refuse: 'link_refused',
  quota_cuisiner_epuise: 'quota_exhausted',
  limite_assistant: 'assistant_limited',
  assistant_indisponible: 'unavailable',
  pas_encore_possible: 'not_yet',
}

function failureOf(error: Error, reading: Reading, resting: boolean): Said | string {
  const reason = error instanceof ErreurApi && error.code !== undefined ? FAILURE_OF_CODE[error.code] : undefined
  if (reason !== undefined) return texts.failure(reason, reading.kind, resting)
  // Coupée en route, la lecture a pu aboutir : la redemander avec le même identifiant rend le brouillon sans relire.
  if (error instanceof ErreurReseau || (error instanceof ErreurApi && error.status >= 500)) return texts.unavailable
  return commonFailure(error)
}

function sameRequest(left: ReadingRequest, right: ReadingRequest): boolean {
  switch (left.kind) {
    case 'link':
      return right.kind === 'link' && right.url === left.url
    case 'photo':
      return (
        right.kind === 'photo' &&
        right.photos.length === left.photos.length &&
        right.photos.every((photo, page) => photo === left.photos[page])
      )
    default:
      return right.kind === left.kind && right.text === left.text
  }
}

/**
 * Lit une recette collée, dictée, une page ou des photos, puis ouvre son brouillon (`opened`), la première photo gardée en mémoire
 * pour le plat (`dishPhotoMemory.ts`). Redonner la même source (les mêmes photos, dans le même ordre) rejoue le même identifiant :
 * l'API rend alors le brouillon déjà lu sans reprendre un usage du mois, ou relit celui dont la lecture a échoué. Une lecture encore
 * en cours (`409 requete_en_cours`, après une coupure) s'ouvre aussi : l'écran du brouillon attend sa fin.
 */
export function useRecipeReading(opened: (draftId: string) => void, resting: boolean) {
  const last = useRef<{ request: ReadingRequest; id: string } | null>(null)
  const pending = useRef(false)
  const open = (draftId: string, reading: Reading) => {
    const [first] = reading.kind === 'photo' ? reading.photos : []
    if (first !== undefined) rememberDishPhoto(draftId, first)
    opened(draftId)
  }
  const mutation = useMutation({
    mutationFn: (reading: Reading) => readRecipe(reading),
    onSuccess: ({ draft_id: draftId }, reading) => open(draftId, reading),
    onError: (error, reading) => {
      if (estRefus(error, 409, 'requete_en_cours')) open(reading.id, reading)
    },
    onSettled: () => {
      pending.current = false
    },
  })

  const read = (request: ReadingRequest) => {
    if (pending.current) return
    pending.current = true
    const read: ReadingRequest =
      request.kind === 'text' || request.kind === 'dictation' ? { kind: request.kind, text: request.text.trim() } : request
    const id = last.current !== null && sameRequest(last.current.request, read) ? last.current.id : crypto.randomUUID()
    last.current = { request: read, id }
    mutation.mutate({ ...read, id })
  }

  const { error, variables } = mutation
  const failure =
    error === null || variables === undefined || estRefus(error, 409, 'requete_en_cours') ? null : failureOf(error, variables, resting)
  // L'échec oublié, la même source redonnée rejoue encore son identifiant : `last` le garde.
  return { read, busy: mutation.isPending, failure, forget: mutation.reset }
}

/** « L'écrire moi-même » : un brouillon vide, ouvert sans modèle ni quota ; une reprise rejoue la même clé et le même identifiant. */
export function useManualDraft(opened: (draftId: string) => void) {
  const pending = useRef(false)
  const mutation = useMutation({
    mutationFn: ({ id, key }: { id: string; key: ReturnType<typeof nouvelleCle> }) => openManualDraft(id, key),
    retry: reessaie,
    retryDelay: delaiDeReprise,
    onSuccess: ({ id }) => opened(id),
    onSettled: () => {
      pending.current = false
    },
  })
  const open = () => {
    if (pending.current) return
    pending.current = true
    mutation.mutate({ id: crypto.randomUUID(), key: nouvelleCle() })
  }
  return { open, busy: mutation.isPending, failure: mutation.error === null ? null : commonFailure(mutation.error) }
}
