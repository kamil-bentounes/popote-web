import { Link } from '@tanstack/react-router'
import { useEffect, useState, type Ref } from 'react'
import { isResolvable, isSessionChore, type ResolvableChore, type SessionChore, type Today } from '../api/ressources/today'
import { AskActions, GestureActions, type CatchUpTarget } from '../fridge/BubbleActions'
import { gesturePhrase } from '../fridge/phrases'
import type { BubbleGesture } from '../fridge/useBubbleGesture'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import type { useChore } from './useChore'

// Le bouton de la chose à faire dans la bulle (spec, § 4.2) ; sa phrase est dans `chores.ts`, son focus dans `useChoreFocus.ts`.

type Chores = ReturnType<typeof useChore>

// Un bouton par chose (`key`) : quand la bulle passe à la suivante, ou de « Jeté » à « Annuler », le second appui d'un double appui
// tombe sur l'ancien bouton, déjà retiré, et ne règle pas la chose suivante.
const choreKey = (chore: ResolvableChore) => `${chore.kind}:${chore.portion_ids.join(',')}`
const choreLabel = (chore: ResolvableChore) => (chore.kind === 'discard' ? texts.chore.discardButton : texts.chore.takeOutButton(chore.portion_ids.length))
const choreVariant = (chore: ResolvableChore) => (chore.kind === 'discard' ? 'blanc' : 'jaune')

type ChoreActionProps = {
  state: Today
  chores: Chores
  /** Les réponses aux questions, celles de la bulle du Frigo (§ 8). */
  gesture: BubbleGesture
  onCatchUp: (target: CatchUpTarget) => void
  arrived: boolean
  ref: Ref<HTMLButtonElement>
}

/**
 * Le bouton sous la phrase : celui de la chose (« Jeté », « Je les sors », « Réessayer »…), l'« Annuler » d'un « Jeté », le lien d'une
 * attente, ou les réponses à une question (« Oui », « Non », « Au frigo »…) et leur suite tant que Popote en parle.
 */
export function ChoreAction({ state, chores, gesture, onCatchUp, arrived, ref }: ChoreActionProps) {
  if (gesturePhrase(gesture, state.day) !== null) return <GestureActions today={state.day} gesture={gesture} />
  const { step, chore: touched } = chores
  const shown = state.chore
  const idle =
    shown === null ? null : isResolvable(shown) ? (
      <Button key={choreKey(shown)} ref={ref} variant={choreVariant(shown)} size="petit" className="mt-2 w-full" onClick={() => chores.resolve(shown)}>
        {choreLabel(shown)}
      </Button>
    ) : isSessionChore(shown) ? (
      <SessionLink chore={shown} />
    ) : (
      <AskActions key={`${shown.kind}:${shown.portion_ids.join(',')}`} question={shown} gesture={gesture} onCatchUp={onCatchUp} />
    )
  if (step === null || touched === null) return arrived ? idle : null
  const undoing = chores.write === 'undo'
  const retouch = (label: string, onClick?: () => void) => (
    <Button key={choreKey(touched)} ref={ref} variant={choreVariant(touched)} size="petit" className="mt-2 w-full" pause={onClick === undefined} onClick={onClick}>
      {label}
    </Button>
  )
  switch (step.name) {
    case 'sending':
    case 'checking':
      return undoing ? <UndoButton key="undo" ref={ref} hold={chores.hold} /> : retouch(texts.chore.waiting)
    // Une annulation en attente n'a pas d'« Annuler » : elle part au retour du réseau.
    case 'pending':
      return undoing ? null : <WithdrawLink ref={ref} chore={touched} onClick={chores.withdraw} />
    case 'uncertain':
      return retouch(texts.chore.retry, chores.retry)
    case 'unverified':
      return retouch(texts.chore.verify, chores.verify)
    case 'refused':
      return undoing ? <UndoButton key="undo" ref={ref} hold={chores.hold} onClick={chores.retry} /> : retouch(choreLabel(touched), chores.retry)
    case 'resolved':
      return step.resolutionId === null ? null : <UndoButton key="undo" ref={ref} hold={chores.hold} onClick={chores.undo} />
    case 'undone':
      return idle
    case 'too-late':
      return null
  }
}

/**
 * L'« Annuler » d'un « Jeté » : son texte reste « Annuler », son nom dit ce qu'il retire. Son délai ne court pas tant que le pointeur
 * est dessus ou que le clavier l'a atteint. Le focus que l'écran y pose après un appui au doigt ou à la souris n'est pas visible, et
 * ne le retient pas : sans quoi le bouton ne partirait jamais.
 */
function UndoButton({ ref, hold, onClick }: { ref: Ref<HTMLButtonElement>; hold: (held: boolean) => void; onClick?: () => void }) {
  const [pointer, setPointer] = useState(false)
  const [keyboard, setKeyboard] = useState(false)
  const held = pointer || keyboard
  useEffect(() => {
    hold(held)
    return () => hold(false)
  }, [hold, held])
  return (
    <Button
      ref={ref}
      variant="blanc"
      size="petit"
      className="mt-2 w-full"
      aria-label={texts.chore.undoDiscard}
      pause={onClick === undefined}
      onClick={onClick}
      onPointerEnter={() => setPointer(true)}
      onPointerLeave={() => setPointer(false)}
      onFocus={(event) => setKeyboard(event.currentTarget.matches(':focus-visible'))}
      onBlur={() => setKeyboard(false)}
    >
      {onClick === undefined ? texts.chore.waiting : texts.chore.undo}
    </Button>
  )
}

/** Ranger ou reprendre se fait dans la session (spec du monde Cuisiner, § 14) : la bulle y mène, comme celle du monde Cuisiner. */
function SessionLink({ chore }: { chore: SessionChore }) {
  return (
    <Link to="/cuisiner/session/$id" params={{ id: chore.session_id }} className="bouton bouton--petit mt-2 w-full">
      {chore.kind === 'to_store' ? texts.chore.store : texts.chore.resume}
    </Link>
  )
}

function WithdrawLink({ ref, chore, onClick }: { ref: Ref<HTMLButtonElement>; chore: ResolvableChore; onClick: () => void }) {
  return (
    <button
      ref={ref}
      type="button"
      className="lien mt-1 min-h-6 px-1 text-encre"
      aria-label={chore.kind === 'discard' ? texts.chore.undoDiscard : texts.chore.undoTakeOut}
      onClick={onClick}
    >
      {texts.chore.undo}
    </button>
  )
}
