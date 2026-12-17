import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ErreurApi, estRefus } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { fridgeKey, type FridgeView } from '../../api/ressources/fridge'
import {
  cancelProductFinish,
  changeProduct,
  finishProduct,
  productKey,
  productOptions,
  QUANTITY_MAX,
  QUANTITY_MIN,
  StaleProduct,
  type ProductChange,
  type ProductDetail,
  type ProductFinishCancelled,
  type ProductFinished,
  type ProductSaved,
  type ShoppingOffer,
  type StockPlace,
} from '../../api/ressources/stock'
import { reessaie } from '../../api/reprises'
import { useEnLigne } from '../../etats/reseau'
import type { Phrase } from '../../textes/budget'
import { fridge } from '../../textes/fridge'
import { shiftDay } from '../../week/days'
import { unknownOutcome } from '../add/useAddSheet'
import { numberOf } from '../add/ticketLines'
import { UNDO_DELAY_MS } from '../dish/useDishGesture'

const texts = fridge.product
const errors = fridge.add.error

/** Ce qui s'écrit dans la feuille, tel quel jusqu'à « Enregistrer ». */
interface ProductForm {
  label: string
  quantity: string
  place: StockPlace
  /** « Bon jusqu'au » : le dernier bon jour (§ 4.3), la veille du `due_on` de l'API. */
  dueOn: string
}

/** Le produit lu sur lequel la saisie a commencé : « Enregistrer » change ce qui en diffère, à sa version. */
type Draft = { base: ProductDetail; form: ProductForm }

/** Une écriture et sa clé : elles naissent au toucher et se gardent d'un essai à l'autre. */
type Sent =
  | { kind: 'save'; base: ProductDetail; change: ProductChange; key: CleIdempotence }
  | { kind: 'finish'; finishId: string; key: CleIdempotence }
  | { kind: 'cancel'; finishId: string; key: CleIdempotence }

type Outcome = { kind: 'saved'; saved: ProductSaved } | { kind: 'finished'; finished: ProductFinished } | { kind: 'cancelled'; cancelled: ProductFinishCancelled }

type Failure = { status: 'uncertain'; sent: Sent } | { status: 'refused' }

const written = (value: number | null) => (value === null ? '' : String(value).replace('.', ','))
const formOf = (product: ProductDetail): ProductForm => ({
  label: product.label,
  quantity: written(product.quantity),
  place: product.place,
  dueOn: product.due_on === null ? '' : shiftDay(product.due_on, -1),
})

/** La longueur que l'API accepte ; le champ ne laisse pas écrire au-delà. */
export const MAX_LABEL = 80

const labelError = (form: ProductForm) => (form.label.trim() === '' ? errors.name : undefined)

const allowed = (quantity: number) => quantity >= QUANTITY_MIN && quantity <= QUANTITY_MAX

/** Ce qui empêche d'enregistrer : une quantité hors des bornes, ou effacée alors que le produit se compte dans une unité. */
function quantityError(form: ProductForm, base: ProductDetail): string | undefined {
  if (form.quantity.trim() === '') return base.unit === null ? undefined : errors.unitWithoutQuantity
  const quantity = numberOf(form.quantity)
  return quantity === null || !allowed(quantity) ? errors.quantity : undefined
}

/** Ce qui a changé depuis la lecture, et seulement cela. Une quantité effacée ne se compte plus (seul un produit sans unité le peut). */
function changeOf({ base, form }: Draft): ProductChange {
  const change: ProductChange = {}
  const label = form.label.trim()
  if (label !== base.label) change.label = label
  const quantity = form.quantity.trim() === '' ? null : numberOf(form.quantity)
  if (quantity !== base.quantity) change.quantity = quantity
  if (form.place !== base.place) change.place = form.place
  const dueOn = form.dueOn === '' ? null : shiftDay(form.dueOn, 1)
  if (dueOn !== base.due_on) change.due_on = dueOn
  return change
}

// Le compteur avance d'un ; arrondi au millième, il ne montre pas les restes des nombres à virgule (2,3 − 1 = 1,2999…).
const stepped = (quantity: number, step: 1 | -1) => Math.round((quantity + step) * 1000) / 1000

/**
 * La feuille d'un produit (§ 11.4) : son nom, sa quantité, son lieu et sa date, enregistrés d'un coup sur la version lue ; « Fini », qui s'annule
 * pendant six secondes, puis la proposition de le remettre sur la liste de courses. Un seul envoi à la fois, même sous un double appui.
 */
export function useProductSheet(productId: string, { onSaved }: { onSaved: () => void }) {
  const queryClient = useQueryClient()
  const online = useEnLigne()
  const read = useQuery(productOptions(productId))
  const [draft, setDraft] = useState<Draft | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const [refused, setRefused] = useState<{ count: number; field: 'label' | 'quantity' }>({ count: 0, field: 'label' })
  const [said, setSaid] = useState<Phrase | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [gone, setGone] = useState(false)
  const [finished, setFinished] = useState<{ finishId: string; offer: ShoppingOffer } | null>(null)
  const [undoable, setUndoable] = useState(false)

  useEffect(() => {
    if (!undoable) return
    const timer = setTimeout(() => setUndoable(false), UNDO_DELAY_MS)
    return () => clearTimeout(timer)
  }, [undoable])

  const product = read.data
  const readGone = read.error instanceof ErreurApi && read.error.status === 404
  const current: Draft | null = draft ?? (product === undefined ? null : { base: product, form: formOf(product) })

  // Ce que l'API a relu prend la place du frigo lu, puis le frigo se relit.
  const showPlaces = ({ places, door }: Pick<ProductSaved, 'places' | 'door'>) => {
    queryClient.setQueriesData<FridgeView>({ queryKey: fridgeKey }, (view) => view && { ...view, places, door })
    void queryClient.invalidateQueries({ queryKey: fridgeKey })
  }

  // La saisie repart du produit relu : celle d'avant visait une version qui n'est plus.
  const showProduct = (next: ProductDetail) => {
    queryClient.setQueryData(productKey(productId), next)
    setDraft(null)
    setShowErrors(false)
  }

  const mutation = useMutation<Outcome, Error, Sent>({
    retry: reessaie,
    mutationFn: async (sent) => {
      switch (sent.kind) {
        case 'save':
          return { kind: 'saved', saved: await changeProduct(sent.base, sent.change, sent.key) }
        case 'finish':
          return { kind: 'finished', finished: await finishProduct(productId, sent.finishId, sent.key) }
        case 'cancel':
          return { kind: 'cancelled', cancelled: await cancelProductFinish(sent.finishId, sent.key) }
      }
    },
    onSuccess: (outcome) => {
      switch (outcome.kind) {
        case 'saved':
          showPlaces(outcome.saved)
          showProduct(outcome.saved.product)
          onSaved()
          return
        case 'finished': {
          const { places, door, finish_id, shopping_offer } = outcome.finished
          showPlaces({ places, door })
          setFinished({ finishId: finish_id, offer: shopping_offer })
          setUndoable(true)
          setSaid(texts.finished(product?.label ?? shopping_offer.label))
          return
        }
        case 'cancelled': {
          const { places, door, product: back } = outcome.cancelled
          showPlaces({ places, door })
          setFinished(null)
          setUndoable(false)
          // Revenu nul : l'autre l'a fini ou retiré entre-temps, rien n'est de retour.
          if (back === null) setGone(true)
          else {
            showProduct(back)
            setSaid(texts.undone(back.label))
          }
        }
      }
    },
    onError: (error, sent) => {
      if (unknownOutcome(error)) setFailure({ status: 'uncertain', sent })
      else if (error instanceof StaleProduct) {
        showProduct(error.current)
        setSaid(texts.changed)
      } else if (estRefus(error, 409, 'recongelation_interdite')) setSaid(texts.noRefreeze)
      else if (estRefus(error, 409, 'annulation_trop_tard')) {
        setUndoable(false)
        setSaid(fridge.gestures.tooLate)
      } else if (error instanceof ErreurApi && error.status === 404) {
        setGone(true)
        void queryClient.invalidateQueries({ queryKey: fridgeKey })
      } else setFailure({ status: 'refused' })
    },
  })

  // L'état de la mutation ne se rend qu'après coup : deux appuis rapprochés le verraient libre tous les deux. À l'issue inconnue,
  // seul « Réessayer » reprend le verrou : un autre geste, envoyé avant de savoir, pourrait viser un produit déjà fini.
  const sending = useRef<'free' | 'busy' | 'uncertain'>('free')
  const send = (sent: Sent, from: 'free' | 'uncertain') => {
    if (sending.current !== from) return
    sending.current = 'busy'
    setFailure(null)
    setSaid(null)
    mutation.mutate(sent, {
      onSuccess: () => void (sending.current = 'free'),
      onError: (error) => void (sending.current = unknownOutcome(error) ? 'uncertain' : 'free'),
    })
  }

  const quantity = numberOf(current?.form.quantity ?? '')
  const edit = (patch: Partial<ProductForm>) => {
    if (current !== null) setDraft({ base: current.base, form: { ...current.form, ...patch } })
  }

  return {
    product,
    form: current?.form ?? null,
    /** Le congélateur n'est offert qu'à un produit jamais décongelé, ou qui y est déjà. */
    places: (['fridge', 'freezer', 'pantry'] as const).filter((place) => place !== 'freezer' || current?.base.freezable === true || current?.base.place === 'freezer'),
    labelError: showErrors && current !== null ? labelError(current.form) : undefined,
    quantityError: showErrors && current !== null ? quantityError(current.form, current.base) : undefined,
    /** Les « Enregistrer » refusés pour un champ à corriger, et le premier de ces champs : chaque refus y ramène le focus. */
    refused,
    // Une relecture en panne garde le produit déjà lu ; seule une 404 dit qu'il est parti (fini, retiré par l'autre).
    unreadable: product === undefined && read.isError && !readGone,
    /** Hors ligne, la lecture attend le réseau : la feuille le dit plutôt que de chercher sans fin. */
    waiting: product === undefined && read.fetchStatus === 'paused',
    gone: gone || readGone,
    said,
    failure: failure?.status ?? null,
    pending: mutation.isPaused && !online,
    busy: mutation.isPending,
    finished,
    /** « Annuler » s'offre tant que le délai court, qu'aucun envoi n'est en route et que le dernier n'est pas à l'issue inconnue. */
    undoable: undoable && !mutation.isPending && failure?.status !== 'uncertain',
    edit,
    canStep: { less: quantity !== null && allowed(stepped(quantity, -1)), more: quantity === null || allowed(stepped(quantity, 1)) },
    /** Un de plus ou de moins ; un produit qu'on ne comptait pas commence à un. */
    step: (step: 1 | -1) => {
      if (quantity === null) {
        if (step === 1) edit({ quantity: '1' })
      } else if (allowed(stepped(quantity, step))) edit({ quantity: written(stepped(quantity, step)) })
    },
    reread: () => void read.refetch(),
    save: () => {
      if (current === null) return
      const field = labelError(current.form) !== undefined ? 'label' : quantityError(current.form, current.base) !== undefined ? 'quantity' : null
      if (field !== null) {
        setShowErrors(true)
        setRefused(({ count }) => ({ count: count + 1, field }))
        return
      }
      const change = changeOf(current)
      if (Object.keys(change).length === 0) onSaved()
      else send({ kind: 'save', base: current.base, change, key: nouvelleCle() }, 'free')
    },
    finish: () => send({ kind: 'finish', finishId: crypto.randomUUID(), key: nouvelleCle() }, 'free'),
    cancel: () => {
      if (finished !== null && undoable) send({ kind: 'cancel', finishId: finished.finishId, key: nouvelleCle() }, 'free')
    },
    /** Rejoue l'écriture à l'issue inconnue, même identifiant, même clé : le serveur ne la fera pas deux fois. */
    retry: () => {
      if (failure?.status === 'uncertain') send(failure.sent, 'uncertain')
    },
  }
}

export type ProductSheetState = ReturnType<typeof useProductSheet>
