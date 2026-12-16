import { useId, useRef, useState, type MouseEvent, type PointerEvent, type Ref } from 'react'
import type { ShoppingLine } from '../api/ressources/shopping'
import { shopping as texts } from '../textes/shopping'
import { Avatar } from '../ui/Avatar'
import { Coche, FlecheRonde, Horloge, Points } from '../ui/icones'
import { initiale } from '../ui/initiale'
import { atHomeOf, purposeOf } from './details'
import type { LineProgress } from './useShoppingWrites'
import { writtenQuantities } from './written'

/** Ce qu'un doigt doit glisser pour agir sur la ligne : plus qu'un geste hésitant, moins que la largeur d'un pouce. */
const SWIPE_PX = 96
/** En deçà, le doigt a seulement tremblé : c'est encore un appui. */
const SLOP_PX = 8

interface ShoppingLineRowProps {
  line: ShoppingLine
  progress: LineProgress | null
  /** Le prénom de l'autre, quand c'est lui qui a coché la ligne : la case porte son initiale. */
  checkedBy: string | null
  /** « ajouté par Léa » : ce que dit une ligne ajoutée à la main. */
  added: string
  onToggle: (event: MouseEvent) => void
  /** Ouvre le « … » de la ligne : l'équivalent au clavier de glisser. */
  onMore: () => void
  onNotFound: () => void
  onRemove: () => void
  boxRef: Ref<HTMLButtonElement>
  moreRef: Ref<HTMLButtonElement>
}

/**
 * Glisser la ligne au doigt : vers la droite (§ 9.3), vers la gauche (§ 9.4) si `onLeft` est donné. Un geste plus vertical que
 * horizontal est un défilement : la ligne le laisse à la page (`touch-action: pan-y`). L'appui qui suit un glissé n'est pas un appui,
 * même vers un côté fermé : la case touchée au départ ne se coche pas.
 */
function useSwipe(onRight: () => void, onLeft: (() => void) | null) {
  const start = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const [offset, setOffset] = useState(0)
  const stop = () => {
    start.current = null
    setOffset(0)
  }
  return {
    offset,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        swiped.current = false
        // À la souris, le « … » suffit : un glissé y serait une sélection de texte manquée.
        if (event.pointerType !== 'mouse') start.current = { x: event.clientX, y: event.clientY }
      },
      onPointerMove: (event: PointerEvent) => {
        if (start.current === null) return
        const dx = event.clientX - start.current.x
        if (Math.abs(event.clientY - start.current.y) > Math.abs(dx)) return stop()
        swiped.current ||= Math.abs(dx) > SLOP_PX
        setOffset(onLeft === null ? Math.max(0, dx) : dx)
      },
      onPointerUp: (event: PointerEvent) => {
        const dx = start.current === null ? 0 : event.clientX - start.current.x
        stop()
        if (dx >= SWIPE_PX) onRight()
        else if (dx <= -SWIPE_PX) onLeft?.()
      },
      onPointerCancel: stop,
      onClickCapture: (event: MouseEvent) => {
        if (!swiped.current) return
        swiped.current = false
        event.preventDefault()
        event.stopPropagation()
      },
    },
  }
}

/**
 * Une ligne (§ 9.2) : une grande case, le nom, la quantité à droite, en petit pour quoi elle est là et ce qu'on en a. La case est un
 * bouton `role="checkbox"` : elle ne change qu'avec la réponse de l'API. Toute ligne se coche de ce qu'elle montre à acheter : une
 * ligne déjà prise dont le besoin a monté, de son reste ; un article ajouté sans quantité, de rien (0381).
 */
export function ShoppingLineRow({ line, progress, checkedBy, added, onToggle, onMore, onNotFound, onRemove, boxRef, moreRef }: ShoppingLineRowProps) {
  const id = useId()
  const checked = line.state === 'checked'
  // Une ligne prise n'est plus à trouver.
  const swipe = useSwipe(onRemove, checked ? null : onNotFound)
  const taken = checked ? writtenQuantities(line.taken ?? []) : ''
  const quantity = taken === '' ? writtenQuantities(line.to_buy) : texts.line.taken(taken)
  const atHome = atHomeOf(line)
  const details = [
    ...(line.state === 'to_resume' ? [texts.line.toResume] : []),
    ...purposeOf(line, added),
    ...(line.recurring ? [texts.line.recurring] : []),
    ...(checkedBy === null ? [] : [texts.line.checkedBy(checkedBy)]),
    ...(atHome === null ? [] : [atHome]),
  ]

  return (
    <li {...swipe.handlers} className="relative touch-pan-y overflow-hidden">
      {swipe.offset > 0 && (
        <span aria-hidden="true" className="absolute inset-y-0 left-0 flex items-center rounded-petit bg-tomate-fonce px-3 font-extrabold text-papier">
          {texts.line.swipeRemove}
        </span>
      )}
      {swipe.offset < 0 && (
        <span aria-hidden="true" className="absolute inset-y-0 right-0 flex items-center rounded-petit bg-jaune px-3 font-extrabold text-texte">
          {texts.line.swipeNotFound}
        </span>
      )}
      <div className="flex items-start gap-3 bg-papier py-2" style={swipe.offset !== 0 ? { transform: `translateX(${swipe.offset}px)` } : undefined}>
        <span className="relative shrink-0">
          <button
            ref={boxRef}
            type="button"
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- une case native change sous le doigt ; celle-ci attend la réponse (comme `Switch`)
            role="checkbox"
            aria-checked={checked}
            aria-labelledby={`${id}-nom`}
            aria-describedby={`${id}-details`}
            aria-busy={progress !== null}
            onClick={onToggle}
            className="lien grid size-11.5 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0"
          >
            {checked && <Coche className="size-6" />}
          </button>
          {checkedBy !== null && (
            // Dit par la description de la case : l'initiale n'est que le dessin.
            <Avatar
              aria-hidden="true"
              name={checkedBy}
              letter={initiale(checkedBy)}
              tone="menthe"
              className="pointer-events-none absolute -right-1.5 -bottom-1.5 size-5 border-2 text-[0.625rem]"
            />
          )}
        </span>
        <div className="min-w-0 flex-auto pt-2">
          <p className="flex items-baseline justify-between gap-2">
            <span id={`${id}-nom`} className={checked ? 'line-through' : undefined}>
              {line.name}
            </span>{' '}
            {quantity !== '' && <span className="shrink-0 text-right">{quantity}</span>}
          </p>{' '}
          <p id={`${id}-details`} className="text-note texte-doux">
            {line.state === 'to_resume' && <FlecheRonde className="mr-1 inline size-4" />}
            {details.join(' · ')}
            {progress === 'waiting' && (
              <>
                {' '}
                <Horloge className="mr-1 inline size-4" />
                {texts.line.pending}
              </>
            )}
          </p>
        </div>
        <button ref={moreRef} type="button" aria-label={texts.line.more(line.name)} onClick={onMore} className="lien grid size-11.5 shrink-0 place-items-center p-0">
          <Points className="size-6" />
        </button>
      </div>
    </li>
  )
}
