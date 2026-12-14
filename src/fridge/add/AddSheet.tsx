import { useEffect, useId, useRef, useState, type ChangeEvent, type ComponentType, type FormEvent } from 'react'
import type { PhotoKind } from '../../api/ressources/stock'
import { Choices } from '../../budget/setup/Choices'
import { fridge } from '../../textes/fridge'
import { today } from '../../textes/today'
import { SoonMark } from '../../today/SoonMark'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { Casserole, Frigo, Micro, Pencil, Sparkle } from '../../ui/icones'
import { Sheet } from '../../ui/Sheet'
import { OfferQuestion, Said } from './OfferQuestion'
import { Ticket } from './Ticket'
import { useAddSheet, type AddSheetState } from './useAddSheet'

const texts = fridge.add
const write = fridge.gestures.write

/**
 * Ajouter (spec du monde Semaine et Frigo, § 11), en feuille par-dessus le frigo : cinq tuiles, puis ce que Popote a compris ou vu, à
 * corriger avant de ranger. L'étiquette vient plus tard : sa tuile dit « Bientôt ».
 */
export function AddSheet({ onLeave }: { onLeave: () => void }) {
  const [open, setOpen] = useState(true)
  const add = useAddSheet()
  return (
    <Sheet open={open} onClose={() => setOpen(false)} afterClose={onLeave} title={texts.title}>
      {add.step === 'tiles' && <Tiles add={add} />}
      {add.step === 'say' && <Say add={add} />}
      {add.step === 'photo' && <Photo add={add} />}
      {add.step === 'ticket' && <Ticket add={add} />}
      {add.step === 'ticket' && <StoreStatus add={add} />}
      {add.step === 'done' && <Done add={add} />}
      <button type="button" className="bouton bouton--blanc mt-4 w-full" onClick={() => setOpen(false)}>
        {texts.close}
      </button>
    </Sheet>
  )
}

const TILE = 'relative flex h-28 flex-col justify-end gap-1 rounded-bloc border-[length:var(--trait)] border-encre px-3 py-2.5 text-left text-encre shadow-dur'

function Tile({ name, Icon, tone, onClick }: { name: string; Icon: ComponentType<{ className?: string }>; tone: string; onClick?: () => void }) {
  return (
    <button type="button" className={classes(TILE, tone, onClick === undefined && 'opacity-60')} disabled={onClick === undefined} onClick={onClick}>
      <span className="absolute top-2.5 right-2.5 grid size-10 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier">
        <Icon className="size-5 stroke-[2.5]" />
      </span>
      <span className="titre text-titre-s leading-none">{name}</span>
      {onClick === undefined && <SoonMark />}
    </button>
  )
}

function Tiles({ add }: { add: AddSheetState }) {
  return (
    <div className="grid grid-cols-2 gap-3 pt-2">
      <Tile name={texts.tiles.say} Icon={Micro} tone="bg-ciel-clair" onClick={add.say} />
      <Tile name={texts.tiles.photo} Icon={Frigo} tone="bg-menthe-pale" onClick={add.photo} />
      <Tile name={texts.tiles.label} Icon={Sparkle} tone="bg-jaune-pale" />
      <Tile name={texts.tiles.ready} Icon={Casserole} tone="bg-rose-pale" onClick={add.readyDish} />
      <Tile name={texts.tiles.hand} Icon={Pencil} tone="bg-papier" onClick={add.byHand} />
    </div>
  )
}

/** « Le dire », par écrit : la voix vient plus tard. Popote lit la phrase ; rien n'est rangé avant le ticket. */
function Say({ add }: { add: AddSheetState }) {
  const fieldId = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  useEffect(() => field.current?.focus(), [])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    add.read(text)
  }
  const failure = add.pending ? write.pending : add.readFailure === 'notUnderstood' ? texts.say.notUnderstood : add.readFailure === 'unavailable' ? texts.say.unavailable : null
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3 pt-2">
      <Button variant="blanc" size="petit" className="self-start" onClick={add.back}>
        {texts.back}
      </Button>
      <div className="champ">
        <label htmlFor={fieldId}>{texts.say.label}</label>
        <textarea ref={field} id={fieldId} value={text} maxLength={500} aria-describedby={`${fieldId}-aide`} onChange={(event) => setText(event.target.value)} />
        <small id={`${fieldId}-aide`}>{texts.say.hint}</small>
      </div>
      <p className="text-note">{today.soon.listening}</p>
      <Button type="submit" busy={add.reading}>
        {texts.say.send}
      </Button>
      <Said phrase={failure} />
      {add.readFailure === 'unavailable' && (
        <div className="flex gap-2">
          <Button variant="blanc" className="flex-1" onClick={add.byHand}>
            {texts.tiles.hand}
          </Button>
          <Button variant="jaune" className="flex-1" onClick={() => add.read(text)}>
            {write.retry}
          </Button>
        </div>
      )}
    </form>
  )
}

/** Ce que Popote dit de la photo : elle attend le réseau, elle regarde, ou elle n'a rien pu voir (§ 11). */
function photoSaid(add: AddSheetState, kind: PhotoKind) {
  if (add.pending) return write.pending
  if (add.looking) return texts.photo.looking
  switch (add.photoFailure) {
    case null:
      return null
    // Le conseil vaut pour ce qui va être repris : le genre choisi maintenant.
    case 'unreadable':
      return texts.photo.unreadable[kind === 'receipt' ? 'receipt' : 'inside']
    case 'unavailable':
      return texts.say.unavailable
    default:
      return texts.photo[add.photoFailure]
  }
}

/**
 * La photo (§ 11.2) : l'appareil photo de l'appareil, dos à la personne ; sur un ordinateur, un fichier. Elle est réduite avant de partir,
 * et Popote n'en garde rien. L'écran rappelle à chaque fois ce que le fournisseur du modèle peut garder.
 */
function Photo({ add }: { add: AddSheetState }) {
  const input = useRef<HTMLInputElement>(null)
  const choiceName = useId()
  const [kind, setKind] = useState<Extract<PhotoKind, 'fridge' | 'receipt'>>('fridge')
  const take = (event: ChangeEvent<HTMLInputElement>) => {
    const [file] = event.target.files ?? []
    // Vidé, le champ rend la même photo reprise : sinon, la choisir à nouveau ne ferait rien.
    event.target.value = ''
    if (file !== undefined) add.look(kind, file)
  }
  const failure = add.photoFailure
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Button variant="blanc" size="petit" className="self-start" onClick={add.back}>
        {texts.back}
      </Button>
      <Choices
        legend={texts.photo.kind}
        name={choiceName}
        options={[
          { value: 'fridge', text: texts.photo.inside },
          { value: 'receipt', text: texts.photo.receipt },
        ]}
        value={kind}
        onChange={setKind}
      />
      <p className="text-note">{texts.photo.provider}</p>
      <Button busy={add.looking} onClick={() => input.current?.click()}>
        {failure === 'unreadable' || failure === 'tooHeavy' ? texts.photo.retake : texts.photo.take}
      </Button>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={take} />
      <Said phrase={photoSaid(add, kind)} />
      {(failure === 'quota' || failure === 'unavailable') && (
        <div className="flex gap-2">
          <Button variant="blanc" className="flex-1" onClick={add.byHand}>
            {texts.tiles.hand}
          </Button>
          {failure === 'unavailable' && (
            <Button variant="jaune" className="flex-1" onClick={add.lookAgain}>
              {write.retry}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** Ce que devient « Ranger » quand il n'est pas fait : en attente du réseau, l'issue inconnue (à rejouer), refusé, ou le frigo changé. */
function StoreStatus({ add }: { add: AddSheetState }) {
  const status = add.pending ? write.pending : add.failure === null ? add.said : write[add.failure]
  return (
    <div className="mt-3 flex flex-col items-start gap-2">
      <Said phrase={status} />
      {add.failure === 'uncertain' && !add.pending && (
        <Button variant="jaune" size="petit" busy={add.storing} onClick={add.retry}>
          {write.retry}
        </Button>
      )}
    </div>
  )
}

/** Rangé : Popote le dit, puis propose de remettre sur la liste de courses chaque produit tombé à zéro, un à un. */
function Done({ add }: { add: AddSheetState }) {
  const [listed, setListed] = useState<string | null>(null)
  const offer = add.offers[0]
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Said phrase={add.said} />
      <Said phrase={listed} />
      {offer !== undefined && (
        <OfferQuestion
          key={offer.product_id}
          offer={offer}
          onAnswered={(added) => {
            setListed(added ? texts.onList(offer.label) : null)
            add.nextOffer()
          }}
        />
      )}
    </div>
  )
}
