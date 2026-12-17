import { useEffect, useId, useRef, useState, type ChangeEvent, type ComponentType, type FormEvent, type Ref, type RefObject } from 'react'
import type { Arrival } from '../../api/ressources/fridge'
import type { PhotoKind } from '../../api/ressources/stock'
import { Choices } from '../../budget/setup/Choices'
import { fridge } from '../../textes/fridge'
import { today } from '../../textes/today'
import { ReadValues } from '../../today/LabelReader'
import { usePopoteResting } from '../../today/usePopoteView'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { Casserole, Frigo, Micro, Pencil, Sparkle } from '../../ui/icones'
import { Sheet } from '../../ui/Sheet'
import { OfferQuestion, Said } from './OfferQuestion'
import { Ticket } from './Ticket'
import { useAddSheet, type AddSheetState, type PhotoFailure, type Step } from './useAddSheet'

const texts = fridge.add
const write = fridge.gestures.write
const labelWords = today.popote.recap.label

/**
 * Ajouter (spec du monde Semaine et Frigo, § 11), en feuille par-dessus le frigo : cinq tuiles, puis ce que Popote a compris, vu ou lu,
 * à corriger avant de ranger.
 */
export function AddSheet({ arrival, onLeave }: { arrival: Arrival; onLeave: () => void }) {
  const [open, setOpen] = useState(true)
  const add = useAddSheet(arrival)
  // La tuile quittée par « Retour » : elle reprend le focus, comme une page qui revient à son lien.
  const [left, setLeft] = useState<LeftStep | null>(null)
  const back = (from: LeftStep) => {
    setLeft(from)
    add.back()
  }
  return (
    <Sheet open={open} onClose={() => setOpen(false)} afterClose={onLeave} title={texts.title}>
      {add.step === 'tiles' && <Tiles add={add} left={left} />}
      {add.step === 'say' && <Say add={add} onBack={() => back('say')} />}
      {add.step === 'photo' && <Photo add={add} onBack={() => back('photo')} />}
      {add.step === 'label' && <Label add={add} onBack={() => back('label')} />}
      {add.step === 'ticket' && <Ticket add={add} />}
      {add.step === 'ticket' && <StoreStatus add={add} />}
      {add.step === 'done' && <Done add={add} />}
      <button type="button" className="bouton bouton--blanc mt-4 w-full" onClick={() => setOpen(false)}>
        {texts.close}
      </button>
    </Sheet>
  )
}

/**
 * « Réessayer » disparaît avec l'échec qu'il répare : le focus passe d'abord au bouton qui lit, occupé pendant la nouvelle lecture, d'où la
 * phrase qui suit se lit.
 */
function retryFrom(reader: RefObject<HTMLButtonElement | null>, retry: () => void) {
  reader.current?.focus()
  retry()
}

/** Une étape qui se quitte par « Retour » : sa tuile reprend le focus. */
type LeftStep = Extract<Step, 'say' | 'photo' | 'label'>

const TILE =
  'relative flex h-28 flex-col justify-end gap-1 rounded-bloc border-[length:var(--trait)] border-encre px-3 py-2.5 text-left text-encre shadow-dur ' +
  'aria-disabled:opacity-60'

interface TileProps {
  name: string
  Icon: ComponentType<{ className?: string }>
  tone: string
  off?: boolean
  onClick: () => void
  ref?: Ref<HTMLButtonElement>
}

/** Une façon d'ajouter. Éteinte quand Popote se repose, elle reste focalisable, comme dans « Ajouter une recette », mais n'ouvre rien. */
function Tile({ name, Icon, tone, off = false, onClick, ref }: TileProps) {
  return (
    <button ref={ref} type="button" className={classes(TILE, tone)} aria-disabled={off || undefined} onClick={off ? undefined : onClick}>
      <span className="absolute top-2.5 right-2.5 grid size-10 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier">
        <Icon className="size-5 stroke-[2.5]" />
      </span>
      <span className="titre text-titre-s leading-none">{name}</span>
    </button>
  )
}

function Tiles({ add, left }: { add: AddSheetState; left: LeftStep | null }) {
  const say = useRef<HTMLButtonElement>(null)
  const photo = useRef<HTMLButtonElement>(null)
  const label = useRef<HTMLButtonElement>(null)
  // Au repos (P9), seul ce qui demande Popote s'éteint : un plat tout prêt s'écrit à la main, sans modèle.
  const resting = usePopoteResting()
  useEffect(() => {
    if (left !== null) ({ say, photo, label })[left].current?.focus()
  }, [left])
  return (
    <div className="flex flex-col gap-3 pt-2">
      {resting && <Said phrase={texts.resting} />}
      <div className="grid grid-cols-2 gap-3">
        <Tile ref={say} name={texts.tiles.say} Icon={Micro} tone="bg-ciel-clair" off={resting} onClick={add.say} />
        <Tile ref={photo} name={texts.tiles.photo} Icon={Frigo} tone="bg-menthe-pale" off={resting} onClick={add.photo} />
        <Tile ref={label} name={texts.tiles.label} Icon={Sparkle} tone="bg-jaune-pale" off={resting} onClick={add.label} />
        <Tile name={texts.tiles.ready} Icon={Casserole} tone="bg-rose-pale" onClick={add.readyDish} />
        <Tile name={texts.tiles.hand} Icon={Pencil} tone="bg-papier" onClick={add.byHand} />
      </div>
    </div>
  )
}

/** « Le dire », par écrit : la voix vient plus tard. Popote lit la phrase ; rien n'est rangé avant le ticket. */
function Say({ add, onBack }: { add: AddSheetState; onBack: () => void }) {
  const fieldId = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const send = useRef<HTMLButtonElement>(null)
  const [text, setText] = useState('')
  useEffect(() => field.current?.focus(), [])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    add.read(text)
  }
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3 pt-2">
      <Button variant="blanc" size="petit" className="self-start" onClick={onBack}>
        {texts.back}
      </Button>
      <div className="champ">
        <label htmlFor={fieldId}>{texts.say.label}</label>
        <textarea ref={field} id={fieldId} value={text} maxLength={500} aria-describedby={`${fieldId}-aide`} onChange={(event) => setText(event.target.value)} />
        <small id={`${fieldId}-aide`}>{texts.say.hint}</small>
      </div>
      <p className="text-note">{texts.say.voiceLater}</p>
      <Button ref={send} type="submit" busy={add.reading} disabled={text.trim() === ''}>
        {texts.say.send}
      </Button>
      <Said phrase={sayFailure(add)} />
      {(add.readFailure === 'notYet' || add.readFailure === 'resting' || add.readFailure === 'unavailable') && (
        <div className="flex gap-2">
          <Button variant="blanc" className="flex-1" onClick={() => add.byHandAfterSaying(text)}>
            {texts.tiles.hand}
          </Button>
          {add.readFailure === 'unavailable' && (
            <Button variant="jaune" className="flex-1" onClick={() => retryFrom(send, () => add.read(text))}>
              {write.retry}
            </Button>
          )}
        </div>
      )}
    </form>
  )
}

/**
 * Ce que Popote dit d'une phrase qu'elle n'a pas lue : elle attend le réseau, ne l'a pas comprise, ne sait pas encore, se repose, ou ne
 * répond pas.
 */
function sayFailure(add: AddSheetState) {
  if (add.pending) return write.pending
  switch (add.readFailure) {
    case null:
      return null
    case 'notYet':
      return texts.notYet
    case 'resting':
      return texts.resting
    default:
      return texts.say[add.readFailure]
  }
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
    case 'notYet':
      return texts.notYet
    case 'resting':
      return texts.resting
    default:
      return texts.photo[add.photoFailure]
  }
}

/**
 * La photo (§ 11.2) : l'appareil photo de l'appareil, dos à la personne ; sur un ordinateur, un fichier. Elle est réduite avant de partir,
 * et Popote n'en garde rien. L'écran rappelle à chaque fois ce que le fournisseur du modèle peut garder.
 */
function Photo({ add, onBack }: { add: AddSheetState; onBack: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const shoot = useRef<HTMLButtonElement>(null)
  const kinds = useRef<HTMLDivElement>(null)
  useEffect(() => kinds.current?.querySelector<HTMLInputElement>('input:checked')?.focus(), [])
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
      <Button variant="blanc" size="petit" className="self-start" onClick={onBack}>
        {texts.back}
      </Button>
      <div ref={kinds}>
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
      </div>
      <p className="text-note">{texts.photo.provider}</p>
      <Button ref={shoot} busy={add.looking} onClick={() => input.current?.click()}>
        {failure === 'unreadable' || failure === 'tooHeavy' ? texts.photo.retake : texts.photo.take}
      </Button>
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={take} />
      <Said phrase={photoSaid(add, kind)} />
      {leadsToHand(failure) && (
        <div className="flex gap-2">
          <Button variant="blanc" className="flex-1" onClick={add.byHand}>
            {texts.tiles.hand}
          </Button>
          {failure === 'unavailable' && (
            <Button variant="jaune" className="flex-1" onClick={() => retryFrom(shoot, add.lookAgain)}>
              {write.retry}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** Les échecs d'une photo qu'une autre photo ne réparerait pas : « À la main » en sort. */
const leadsToHand = (failure: PhotoFailure | null) => failure === 'quota' || failure === 'notYet' || failure === 'resting' || failure === 'unavailable'

// Le devant et le dos du même emballage, et une photo de près du tableau : l'API n'en lit pas plus.
const MAX_LABEL_PHOTOS = 3

/** Ce que Popote dit de l'étiquette : elle attend le réseau, elle lit, ou elle n'a rien pu lire (§ 11). */
function labelSaid(add: AddSheetState, tooMany: boolean) {
  if (tooMany) return labelWords.tooMany
  if (add.pending) return write.pending
  if (add.labelling) return labelWords.reading
  switch (add.labelFailure) {
    case null:
      return null
    case 'unreadable':
      return texts.label.unreadable
    case 'unavailable':
      return texts.say.unavailable
    case 'notYet':
      return texts.notYet
    case 'resting':
      return texts.resting
    default:
      return texts.photo[add.labelFailure]
  }
}

/**
 * Une étiquette (§ 11.3) : le parcours « apprendre un produit » d'« Aujourd'hui ». Une à trois photos du même emballage, réduites sur
 * l'appareil ; les valeurs lues se corrigent, et « Garder » apprend le produit au foyer avant que le ticket demande combien il y en a.
 * Sans `capture` : le téléphone propose l'appareil photo ou ses images, qui seules en donnent plusieurs.
 */
function Label({ add, onBack }: { add: AddSheetState; onBack: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const take = useRef<HTMLButtonElement>(null)
  const [tooMany, setTooMany] = useState(false)
  useEffect(() => take.current?.focus(), [])
  const choose = () => input.current?.click()
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])]
    // Vidé, le champ rend les mêmes photos reprises : sinon, les choisir à nouveau ne ferait rien.
    event.target.value = ''
    if (files.length === 0) return
    setTooMany(files.length > MAX_LABEL_PHOTOS)
    if (files.length <= MAX_LABEL_PHOTOS) add.readLabel(files)
  }
  const failure = add.labelFailure
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Button variant="blanc" size="petit" className="self-start" onClick={onBack}>
        {texts.back}
      </Button>
      <p className="text-note">{texts.photo.provider}</p>
      <input ref={input} type="file" accept="image/*" multiple aria-label={texts.label.take} hidden onChange={pick} />
      {add.labelRead === null ? (
        <>
          <Button ref={take} busy={add.labelling} onClick={choose}>
            {failure === 'unreadable' || failure === 'tooHeavy' ? texts.photo.retake : texts.label.take}
          </Button>
          <Said phrase={labelSaid(add, tooMany)} />
          {leadsToHand(failure) && (
            <div className="flex gap-2">
              <Button variant="blanc" className="flex-1" onClick={add.byHand}>
                {texts.tiles.hand}
              </Button>
              {failure === 'unavailable' && (
                <Button variant="jaune" className="flex-1" onClick={() => retryFrom(take, add.readLabelAgain)}>
                  {write.retry}
                </Button>
              )}
            </div>
          )}
        </>
      ) : (
        <ReadValues food={null} reading={add.labelRead} paused={false} saveText={texts.label.keep} onRetake={choose} onLearned={add.keep} />
      )}
    </div>
  )
}

/** Ce que devient « Ranger » quand il n'est pas fait : en attente du réseau, l'issue inconnue (à rejouer), refusé, ou le frigo changé. */
function StoreStatus({ add }: { add: AddSheetState }) {
  const status = add.pending ? write.pending : add.failure === null ? add.said : write[add.failure]
  const uncertain = add.failure === 'uncertain' && !add.pending
  // « Ranger » se cache quand l'issue est inconnue : le focus ne doit pas tomber avec lui.
  const retry = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (uncertain) retry.current?.focus()
  }, [uncertain])
  return (
    <div className="mt-3 flex flex-col items-start gap-2">
      <Said phrase={status} />
      {uncertain && (
        <Button ref={retry} variant="jaune" size="petit" busy={add.storing} onClick={add.retry}>
          {write.retry}
        </Button>
      )}
    </div>
  )
}

/** Rangé : Popote le dit, puis propose de remettre sur la liste de courses chaque produit tombé à zéro, un à un. */
function Done({ add }: { add: AddSheetState }) {
  const [listed, setListed] = useState<string | null>(null)
  const [answered, setAnswered] = useState(0)
  const stored = useRef<HTMLOutputElement>(null)
  const onList = useRef<HTMLOutputElement>(null)
  const question = useRef<HTMLParagraphElement>(null)
  const offer = add.offers[0]
  // La feuille d'avant a disparu : le focus va à « C'est rangé », puis, après chaque réponse, à la question suivante, sinon à ce qui
  // vient d'être fait.
  useEffect(() => {
    const next = answered === 0 ? stored : question.current !== null ? question : listed === null ? stored : onList
    next.current?.focus()
  }, [answered, listed])
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Said ref={stored} phrase={add.said} />
      <Said ref={onList} phrase={listed} />
      {offer !== undefined && (
        <OfferQuestion
          ref={question}
          key={offer.product_id}
          offer={offer}
          onAnswered={(added) => {
            setListed(added ? texts.onList(offer.label) : null)
            setAnswered((count) => count + 1)
            add.nextOffer()
          }}
        />
      )}
    </div>
  )
}
