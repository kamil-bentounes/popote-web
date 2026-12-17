import { useEffect, useId, useRef, useState } from 'react'
import { StrongPhrase } from '../../budget/StrongPhrase'
import { Choices } from '../../budget/setup/Choices'
import { fridge } from '../../textes/fridge'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { Sheet } from '../../ui/Sheet'
import { useBackCloses } from '../../ui/useBackCloses'
import { OfferQuestion } from '../add/OfferQuestion'
import { MAX_LABEL, useProductSheet, type ProductSheetState } from './useProductSheet'

const texts = fridge.product
const write = fridge.gestures.write

interface ProductSheetProps {
  productId: string
  /** Le nom lu sur l'étagère : le titre de la feuille avant que le produit soit relu. */
  label: string
  /** La feuille est fermée et redescendue : le frigo reprend la main. */
  onLeave: () => void
}

/** La feuille d'un produit (spec du monde Semaine et Frigo, § 11.4) : changer son nom, sa quantité, son lieu, sa date, ou le dire fini. */
export function ProductSheet({ productId, label, onLeave }: ProductSheetProps) {
  const [open, setOpen] = useState(true)
  useBackCloses('product', open, () => setOpen(false))
  const sheet = useProductSheet(productId, { onSaved: () => setOpen(false) })
  return (
    <Sheet open={open} onClose={() => setOpen(false)} afterClose={onLeave} title={sheet.product?.label ?? label}>
      {sheet.gone ? (
        <p className="text-texte">{texts.gone}</p>
      ) : sheet.unreadable ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-texte">
            <StrongPhrase phrase={texts.unavailable} />
          </p>
          <button type="button" className="bouton bouton--blanc" onClick={sheet.reread}>
            {write.retry}
          </button>
        </div>
      ) : sheet.waiting ? (
        <p className="text-texte">{fridge.waitingForNetwork}</p>
      ) : sheet.form === null ? (
        <p className="text-texte">{texts.loading}</p>
      ) : (
        <ProductContent sheet={sheet} />
      )}
      <button type="button" className="bouton bouton--blanc mt-4 w-full" onClick={() => setOpen(false)}>
        {texts.close}
      </button>
    </Sheet>
  )
}

function ProductContent({ sheet }: { sheet: ProductSheetState }) {
  const [listed, setListed] = useState<string | null>(null)
  const [answered, setAnswered] = useState(false)
  const phrase = useRef<HTMLOutputElement>(null)
  // Le bouton touché disparaît (« Fini », « Annuler », la question) ou se fige (issue inconnue) : le focus va à la phrase qui dit la suite.
  const { finished } = sheet
  const stage = finished === null ? 'form' : answered ? 'answered' : 'finished'
  const landing = `${stage}:${sheet.failure === 'uncertain'}`
  const landed = useRef(landing)
  useEffect(() => {
    if (landed.current === landing) return
    landed.current = landing
    phrase.current?.focus()
  }, [landing])
  // « Annuler » disparaît sans changer d'étape : touché, son envoi part (hors ligne, il attend) ; ou son délai passe. Le focus perdu
  // avec lui va à la phrase ; posé ailleurs, il y reste.
  const { undoable } = sheet
  const wasUndoable = useRef(undoable)
  useEffect(() => {
    const undoGone = wasUndoable.current && !undoable
    wasUndoable.current = undoable
    if (undoGone && (document.activeElement === null || document.activeElement === document.body)) phrase.current?.focus()
  }, [undoable])

  const message = sheet.failure === null ? (sheet.pending ? write.pending : (listed ?? sheet.said)) : write[sheet.failure]
  const offered = finished !== null && !answered && !sheet.undoable && !sheet.busy && sheet.failure === null
  return (
    <div className="flex flex-col gap-3">
      {/* Toujours là, même vide : une région qui naît avec son texte n'est pas toujours lue. */}
      <output ref={phrase} tabIndex={-1} className="text-texte empty:hidden">
        {message === null ? null : typeof message === 'string' ? message : <StrongPhrase phrase={message} />}
      </output>
      {(sheet.undoable || sheet.failure === 'uncertain') && (
        <div className="flex gap-3">
          {sheet.failure === 'uncertain' && (
            <button type="button" className="bouton bouton--blanc bouton--petit" onClick={sheet.retry}>
              {write.retry}
            </button>
          )}
          {sheet.undoable && (
            <button type="button" className="bouton bouton--blanc bouton--petit" onClick={sheet.cancel}>
              {fridge.gestures.undo}
            </button>
          )}
        </div>
      )}
      {finished === null ? (
        <ProductForm sheet={sheet} />
      ) : (
        offered && (
          <OfferQuestion
            offer={finished.offer}
            onAnswered={(added) => {
              setListed(added ? fridge.add.onList(finished.offer.label) : null)
              setAnswered(true)
            }}
          />
        )
      )}
    </div>
  )
}

function ProductForm({ sheet }: { sheet: ProductSheetState }) {
  const placeName = useId()
  const name = useRef<HTMLInputElement>(null)
  const quantity = useRef<HTMLInputElement>(null)
  const { form, product, refused } = sheet
  useEffect(() => {
    if (refused.count > 0) (refused.field === 'label' ? name : quantity).current?.focus()
  }, [refused])
  if (form === null || product === undefined) return null
  return (
    // Figée à l'issue inconnue : un autre geste, parti avant de savoir, pourrait viser un produit déjà fini.
    <fieldset disabled={sheet.failure === 'uncertain'} className="flex flex-col gap-3">
      {product.to_check && <p className="text-texte font-extrabold">{texts.toCheck}</p>}
      <Field
        ref={name}
        label={texts.name}
        autoComplete="off"
        maxLength={MAX_LABEL}
        value={form.label}
        onChange={(event) => sheet.edit({ label: event.target.value })}
        erreur={sheet.labelError}
      />
      <div className="flex items-end gap-2">
        <button
          type="button"
          className="bouton bouton--blanc bouton--petit mb-1 min-w-12 font-titre text-titre-s"
          aria-label={texts.less}
          aria-disabled={!sheet.canStep.less}
          onClick={() => sheet.step(-1)}
        >
          −
        </button>
        <Field
          ref={quantity}
          className="min-w-0 flex-1"
          label={texts.quantity}
          inputMode="decimal"
          autoComplete="off"
          value={form.quantity}
          onChange={(event) => sheet.edit({ quantity: event.target.value })}
          aide={product.unit === null ? undefined : texts.inUnit(product.unit)}
          erreur={sheet.quantityError}
        />
        <button
          type="button"
          className="bouton bouton--blanc bouton--petit mb-1 min-w-12 font-titre text-titre-s"
          aria-label={texts.more}
          aria-disabled={!sheet.canStep.more}
          onClick={() => sheet.step(1)}
        >
          +
        </button>
      </div>
      <Choices
        legend={texts.place}
        name={placeName}
        options={sheet.places.map((place) => ({ value: place, text: fridge.place[place] }))}
        value={form.place}
        onChange={(place) => sheet.edit({ place })}
      />
      <Field type="date" label={texts.dueOn} autoComplete="off" value={form.dueOn} onChange={(event) => sheet.edit({ dueOn: event.target.value })} />
      <div className="flex gap-3">
        <Button className="flex-1" busy={sheet.busy} onClick={sheet.save}>
          {texts.save}
        </Button>
        <Button variant="blanc" className="flex-1" busy={sheet.busy} onClick={sheet.finish}>
          {texts.finish}
        </Button>
      </div>
    </fieldset>
  )
}
