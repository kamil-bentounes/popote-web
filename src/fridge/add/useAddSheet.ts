import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ErreurApi, ErreurReseau, estRefus } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { assistantLimitOptions, readLabel } from '../../api/ressources/assistant'
import { fridgeKey, fridgeOptions, type Arrival, type FridgeView } from '../../api/ressources/fridge'
import {
  readStockPhoto,
  readStockRecap,
  StockChanged,
  storeStockBatch,
  type PhotoKind,
  type ShoppingOffer,
  type StockBatch,
  type StockBatchDone,
  type StockPlaces,
} from '../../api/ressources/stock'
import { weekOptions } from '../../api/ressources/week'
import { reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { fridge } from '../../textes/fridge'
import type { LearnedFood } from '../../today/LabelReader'
import { parisDay } from '../../week/days'
import { PhotoTooHeavy, PhotoUnreadable, shrinkPhoto } from './photo'
import { blankLine, errorsOf, itemOf, labelLine, linesOf, photoLinesOf, readyDishLine, rebase, type ChangeLine, type NewLine, type TicketLine } from './ticketLines'

const texts = fridge.add
const list = new Intl.ListFormat('fr', { type: 'conjunction' })

export type Step = 'tiles' | 'say' | 'photo' | 'label' | 'ticket' | 'done'

/** D'où vient le ticket : une phrase que Popote a comprise, une photo qu'elle a lue, une étiquette, ou la main de la personne. */
export type TicketOrigin = 'said' | 'photo' | 'label' | 'hand'

/** Pourquoi Popote n'a rien vu sur la photo ; chacun a son texte et sa sortie (§ 11 et § 11.2). */
export type PhotoFailure = 'unreadable' | 'tooHeavy' | 'quota' | 'notYet' | 'resting' | 'unavailable'

type TakenPhoto = { kind: PhotoKind; file: File }

/** Le lot et sa clé naissent à « Ranger », et se gardent d'un essai à l'autre : rejoué, il ne range rien de plus. */
type Sent = { batch: StockBatch; key: CleIdempotence; lines: readonly TicketLine[] }

/** Un lot pas rangé : son issue est inconnue (à rejouer à l'identique), ou il est refusé sans raison à dire. */
type Failure = { status: 'uncertain'; sent: Sent } | { status: 'refused' }

// Le serveur traite encore la même clé, ou la réponse s'est perdue : l'issue n'est pas connue, et rejouer la même clé ne refera rien.
export const unknownOutcome = (error: Error) => error instanceof ErreurReseau || (error instanceof ErreurApi && error.code === 'requete_en_cours')

// Aucun modèle admis ne sait encore faire cette lecture : réessayer rejouerait le même refus.
const notYetPossible = (error: Error): boolean => estRefus(error, 503, 'pas_encore_possible')

// Popote se repose (P9) : réessayer rejouerait le même refus jusqu'à son retour.
const popoteResting = (error: Error): boolean => estRefus(error, 409, 'popote_au_repos')

// Popote au repos ou sa limite atteinte : la limite relue éteint les tuiles qui la demandent.
const restOrLimit = (error: Error): boolean => popoteResting(error) || estRefus(error, 429, 'limite_assistant')

function photoFailureOf(error: Error): PhotoFailure {
  if (error instanceof PhotoUnreadable) return 'unreadable'
  if (error instanceof PhotoTooHeavy) return 'tooHeavy'
  if (!(error instanceof ErreurApi)) return 'unavailable'
  if (notYetPossible(error)) return 'notYet'
  if (popoteResting(error)) return 'resting'
  switch (error.status) {
    case 413:
      return 'tooHeavy'
    // La photo part toujours en JPEG : seul son contenu peut être refusé.
    case 415:
    case 422:
      return 'unreadable'
    case 429:
      return 'quota'
    default:
      return 'unavailable'
  }
}

/** Les plats rangés avec des valeurs estimées : Popote propose après coup d'en photographier l'étiquette (§ 11.1). */
function storedPhrase(lines: readonly TicketLine[]): Phrase {
  const estimated = lines.filter((line) => line.checked && line.kind === 'new' && line.asDish && line.dish?.estimated === true).map((line) => line.name.trim())
  return texts.stored(estimated.length === 0 ? null : list.format(estimated))
}

/**
 * Ajouter (§ 11) : les tuiles, « Le dire » et le ticket de ce que Popote a compris, qui se corrige ligne à ligne avant « Ranger ».
 * Rien n'est rangé avant ; « Ranger » écrit tout d'un coup, une seule fois même sous un double appui.
 */
export function useAddSheet(arrival: Arrival) {
  const queryClient = useQueryClient()
  const { data: view } = useQuery(fridgeOptions(arrival))
  const today = view === undefined ? null : parisDay(view.server_now)
  const lineErrors = (line: TicketLine) => errorsOf(line, today)
  const online = useEnLigne()
  const [step, setStep] = useState<Step>('tiles')
  const [lines, setLines] = useState<TicketLine[]>([])
  const [origin, setOrigin] = useState<TicketOrigin>('hand')
  const [written, setWritten] = useState<string | null>(null)
  const [seenCount, setSeenCount] = useState(0)
  const [truncated, setTruncated] = useState(false)
  const [editing, setEditing] = useState(false)
  // Les lignes du ticket au dernier « Ranger » refusé : seules elles montrent leurs erreurs, une ligne ajoutée ensuite naît vierge.
  const [judged, setJudged] = useState<ReadonlySet<string>>(new Set())
  const [invalidAttempts, setInvalidAttempts] = useState(0)
  const [said, setSaid] = useState<Phrase | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [offers, setOffers] = useState<readonly ShoppingOffer[]>([])

  const rereadLimit = (error: Error) => {
    if (restOrLimit(error)) void queryClient.invalidateQueries({ queryKey: assistantLimitOptions.queryKey })
  }

  const reading = useMutation({
    mutationFn: readStockRecap,
    onError: rereadLimit,
    onSuccess: (recap) => {
      if (!recap.understood || recap.items.length === 0) return
      setLines(linesOf(recap.items))
      setOrigin('said')
      setTruncated(recap.warnings.includes('truncated'))
      setEditing(false)
      setStep('ticket')
    },
  })

  // Réduite à chaque envoi, « Réessayer » compris : seul le fichier choisi est gardé pour réessayer, jamais une copie réduite de plus.
  const looking = useMutation({
    mutationFn: async ({ kind, file }: TakenPhoto) => readStockPhoto(kind, await shrinkPhoto(file)),
    onError: rereadLimit,
    onSuccess: (recap) => {
      if (!recap.understood || recap.items.length === 0) return
      setLines(photoLinesOf(recap.items))
      setOrigin('photo')
      setSeenCount(recap.items.length)
      setTruncated(recap.warnings.includes('truncated'))
      setEditing(false)
      setStep('ticket')
    },
  })

  // L'étiquette se lit comme la photo : chaque photo réduite à chaque envoi, rien d'écrit avant « Garder » (§ 11.3).
  const labelling = useMutation({
    mutationFn: async (files: File[]) => readLabel(await Promise.all(files.map((file) => shrinkPhoto(file)))),
    onError: rereadLimit,
  })

  // Ce que l'API a relu prend la place du frigo lu ; la semaine (des parts sont peut-être arrivées) et le frigo sont à relire.
  const showPlaces = (places: StockPlaces, door?: StockBatchDone['door']) => {
    queryClient.setQueriesData<FridgeView>({ queryKey: fridgeKey }, (view) => view && { ...view, places, door: door ?? view.door })
    void queryClient.invalidateQueries({ queryKey: fridgeKey })
    void queryClient.invalidateQueries({ queryKey: weekOptions.queryKey })
  }

  const storing = useMutation<StockBatchDone, Error, Sent>({
    retry: reessaie,
    mutationFn: ({ batch, key }) => storeStockBatch(batch, key),
    onSuccess: (done, sent) => {
      showPlaces(done.places, done.door)
      setSaid(storedPhrase(sent.lines))
      setOffers(done.shopping_offers)
      setStep('done')
    },
    onError: (error, sent) => {
      if (unknownOutcome(error)) setFailure({ status: 'uncertain', sent })
      else if (error instanceof StockChanged) {
        showPlaces(error.places)
        setLines((current) => rebase(current, error.places))
        // Les lignes se relisent avant un nouveau « Ranger » : en saisie, l'avant recalé ne se verrait pas.
        setEditing(false)
        setSaid(texts.ticket.changed)
      } else setFailure({ status: 'refused' })
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis rapprochés le verraient libre tous les deux.
  // Rangé, le verrou reste pris : il n'y a plus rien à ranger. À l'issue inconnue, seul « Réessayer » le reprend,
  // même si un second appui sur « Ranger » arrive avant que le ticket se fige.
  const sending = useRef<'free' | 'busy' | 'uncertain'>('free')
  const send = (sent: Sent, from: 'free' | 'uncertain') => {
    if (sending.current !== from) return
    sending.current = 'busy'
    setFailure(null)
    setSaid(null)
    storing.mutate(sent, {
      onError: (error) => void (sending.current = unknownOutcome(error) ? 'uncertain' : 'free'),
    })
  }

  const writeOne = (line: NewLine, from: Extract<TicketOrigin, 'label' | 'hand'>, recalled: string | null = null) => {
    setLines([line])
    setOrigin(from)
    setWritten(recalled)
    setTruncated(false)
    setEditing(true)
    setJudged(new Set())
    setSaid(null)
    setStep('ticket')
  }

  const store = () => {
    const toStore = lines.filter((line) => line.checked)
    if (toStore.some((line) => Object.keys(lineErrors(line)).length > 0)) {
      setEditing(true)
      setJudged(new Set(lines.map((line) => line.id)))
      setInvalidAttempts((count) => count + 1)
      return
    }
    send({ batch: { id: crypto.randomUUID(), items: toStore.map(itemOf) }, key: nouvelleCle(), lines }, 'free')
  }

  return {
    step,
    lines,
    /** Une phrase comprise dit « Si j'ai bien compris : », une photo lue « J'en vois N. » ; écrit à la main, le ticket ne dit rien. */
    origin,
    /** La phrase que Popote n'a pas lue, rappelée au-dessus du ticket écrit à la main ; nulle sinon. */
    written,
    /** Ce que Popote a vu sur la photo, avant toute correction. */
    seenCount,
    truncated,
    editing,
    /** Les « Ranger » refusés pour une ligne à corriger : chacun mène le focus à son premier champ en erreur. */
    invalidAttempts,
    said,
    offers,
    reading: reading.isPending,
    /** Ce qui empêche de ranger une ligne, au jour de l'API, une fois qu'un « Ranger » l'a refusée. */
    shownErrors: (line: TicketLine) => (judged.has(line.id) ? lineErrors(line) : {}),
    /** Popote n'a rien reconnu, ne sait pas encore lire une phrase, se repose, ou ne répond pas. */
    readFailure:
      reading.data?.understood === false || reading.data?.items.length === 0
        ? ('notUnderstood' as const)
        : reading.error === null
          ? null
          : notYetPossible(reading.error)
            ? ('notYet' as const)
            : restOrLimit(reading.error)
              ? ('resting' as const)
              : ('unavailable' as const),
    storing: storing.isPending,
    failure: failure?.status ?? null,
    looking: looking.isPending,
    photoFailure:
      looking.data?.understood === false || looking.data?.items.length === 0 ? ('unreadable' as const) : looking.error === null ? null : photoFailureOf(looking.error),
    labelling: labelling.isPending,
    /** Les valeurs lues sur l'étiquette, à relire avant « Garder ». */
    labelRead: labelling.data ?? null,
    labelFailure: labelling.error === null ? null : photoFailureOf(labelling.error),
    /** Hors ligne, l'envoi attend le réseau : seule l'absence de réseau fait dire « En attente. ». */
    pending: (storing.isPaused || reading.isPaused || looking.isPaused || labelling.isPaused) && !online,
    say: () => {
      reading.reset()
      setStep('say')
    },
    read: (text: string) => {
      if (text.trim() !== '' && !reading.isPending) reading.mutate(text)
    },
    photo: () => {
      looking.reset()
      setStep('photo')
    },
    look: (kind: PhotoKind, file: File) => {
      if (!looking.isPending) looking.mutate({ kind, file })
    },
    /** « Réessayer » quand Popote ne répond pas : la même photo, du même genre. */
    lookAgain: () => {
      if (looking.variables !== undefined && !looking.isPending) looking.mutate(looking.variables)
    },
    label: () => {
      labelling.reset()
      setStep('label')
    },
    readLabel: (files: File[]) => {
      if (!labelling.isPending) labelling.mutate(files)
    },
    /** « Réessayer » quand Popote ne répond pas : les mêmes photos. */
    readLabelAgain: () => {
      if (labelling.variables !== undefined && !labelling.isPending) labelling.mutate(labelling.variables)
    },
    /** « Garder » a appris le produit : le ticket demande combien il y en a. */
    keep: ({ name, unit }: Pick<LearnedFood, 'name' | 'unit'>) => writeOne(labelLine(name, unit ?? null), 'label'),
    /** « À la main » : un ticket d'une ligne vide, à écrire. */
    byHand: () => writeOne(blankLine(), 'hand'),
    /** « À la main » après une phrase que Popote n'a pas lue : elle reste sous les yeux, pour ne pas avoir à s'en souvenir. */
    byHandAfterSaying: (text: string) => writeOne(blankLine(), 'hand', text.trim()),
    /** « Un plat tout prêt » (§ 11.3) : un ticket d'une ligne de parts, à écrire. */
    readyDish: () => writeOne(readyDishLine(), 'hand'),
    back: () => setStep('tiles'),
    edit: () => setEditing(true),
    change: (id: string, patch: Partial<NewLine> | Partial<ChangeLine>) =>
      setLines((current) => current.map((line) => (line.id === id ? ({ ...line, ...patch } as TicketLine) : line))),
    remove: (id: string) => setLines((current) => current.filter((line) => line.id !== id)),
    /** « Tout cocher » : sauf un produit que Popote n'a pas trouvé, qui ne se range pas. */
    checkAll: () => setLines((current) => current.map((line) => (line.kind === 'change' && line.productId === null ? line : { ...line, checked: true }))),
    addForgotten: () => {
      setLines((current) => [...current, blankLine()])
      setEditing(true)
    },
    store,
    /** Rejoue le lot à l'issue inconnue, même identifiant, même clé : le serveur ne le rangera pas deux fois. */
    retry: () => {
      if (failure?.status === 'uncertain') send(failure.sent, 'uncertain')
    },
    nextOffer: () => setOffers((current) => current.slice(1)),
  }
}

export type AddSheetState = ReturnType<typeof useAddSheet>
