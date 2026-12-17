import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { StoragePlacement } from '../api/ressources/cooking-storing'
import { kitchen } from '../textes/kitchen'
import { classes } from '../ui/classes'
import { Flocon, Frigo } from '../ui/icones'
import { initiale } from '../ui/initiale'
import { swallowNextClick } from '../ui/swallowNextClick'
import { recipeColor } from './recipeColor'

const texts = kitchen.storing

export type Place = 'fridge' | 'freezer'
const PLACES = ['fridge', 'freezer'] as const
const FRIDGE_ONLY = ['fridge'] as const
const OTHER: Record<Place, Place> = { fridge: 'freezer', freezer: 'fridge' }
const ICON = { fridge: Frigo, freezer: Flocon }

/** En deçà, le pointeur n'a pas bougé : c'est un toucher, qui change le jeton de colonne. */
const DRAG_SLOP_PX = 8

/** Un jeton : une barquette, ronde, à la couleur de sa recette. */
export const TOKEN =
  'grid size-11 touch-none place-items-center rounded-full border-[length:var(--trait-fin)] border-encre font-extrabold text-encre select-none'

interface StorePlacesProps {
  placements: readonly StoragePlacement[]
  /** Les recettes, dans l'ordre du dressage : chacune garde sa couleur. */
  recipeIds: readonly string[]
  titleOf: (recipeId: string) => string
  nameOf: (personId: string) => string
  /** Faux : cuit il y a plus de deux jours, tout est au frigo, et ses jetons n'en bougent plus. */
  freezerOffered: boolean
  /** Une barquette de `placements[rank]` passe dans l'autre colonne. */
  onMove: (rank: number, to: Place) => void
}

/**
 * Les deux colonnes de « Où je les range ? » (§ 12.2) : un jeton par barquette, la couleur de sa recette et l'initiale de sa personne.
 * Un jeton touché, ou glissé sur l'autre colonne, y passe ; le focus le suit, pour qu'un clavier enchaîne les jetons sans se perdre. Sans
 * congélateur offert, il ne reste que le frigo, et des jetons qui ne se touchent pas.
 */
export function StorePlaces({ placements, recipeIds, titleOf, nameOf, freezerOffered, onMove }: StorePlacesProps) {
  const headings = useId()
  // Un objet neuf par déplacement : le même jeton déplacé deux fois reprend le focus deux fois.
  const [moved, setMoved] = useState<{ rank: number; to: Place } | null>(null)
  const movedToken = useRef<HTMLButtonElement>(null)
  useEffect(() => movedToken.current?.focus(), [moved])

  const move = (rank: number, to: Place) => {
    onMove(rank, to)
    setMoved({ rank, to })
  }
  const grab = useTokenDrag(move)

  return (
    <div className={classes('grid gap-3', freezerOffered && 'grid-cols-2')}>
      {(freezerOffered ? PLACES : FRIDGE_ONLY).map((place) => {
        const Icon = ICON[place]
        return (
          <div
            key={place}
            data-column={place}
            className="flex min-h-28 flex-col gap-2 rounded-petit border-[length:var(--trait-fin)] border-encre p-2"
          >
            <h3 id={`${headings}-${place}`} className="flex items-center gap-1 text-libelle font-extrabold">
              <Icon className="size-5 shrink-0" />
              {texts[place]}
            </h3>
            {/* oxlint-disable-next-line jsx-a11y/no-redundant-roles -- WebKit retire la sémantique d'une liste sans puces : le rôle la garde */}
            <ul role="list" aria-labelledby={`${headings}-${place}`} className="flex flex-wrap gap-1.5">
              {placements.flatMap((placement, rank) =>
                Array.from({ length: placement[place] }, (_, index) => {
                  const title = titleOf(placement.recipe_id)
                  const name = nameOf(placement.person_id)
                  const count = placement[place]
                  const last = index === count - 1
                  const look = classes(TOKEN, recipeColor(recipeIds, placement.recipe_id))
                  return (
                    <li key={`${rank}-${index}`}>
                      {freezerOffered ? (
                        <button
                          type="button"
                          ref={last && moved?.rank === rank && moved.to === place ? movedToken : undefined}
                          aria-label={
                            place === 'fridge' ? texts.toFreezer(title, name, index + 1, count) : texts.toFridge(title, name, index + 1, count)
                          }
                          className={look}
                          onClick={() => move(rank, OTHER[place])}
                          onPointerDown={(event) => grab(rank, place, event)}
                        >
                          {initiale(name)}
                        </button>
                      ) : (
                        <>
                          <span aria-hidden="true" className={look}>
                            {initiale(name)}
                          </span>
                          <span className="sr-only">{texts.token(title, name, index + 1, count)}</span>
                        </>
                      )}
                    </li>
                  )
                }),
              )}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

const columnAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-column]')?.dataset.column

/**
 * Glisser un jeton sur l'autre colonne, l'équivalent au pointeur de le toucher. Le jeton suit le pointeur dès qu'il a bougé ; lâché sur
 * l'autre colonne il y passe, ailleurs il revient. Les jetons ne font pas défiler la page (`touch-none`) : le doigt les emporte aussitôt.
 */
function useTokenDrag(move: (rank: number, to: Place) => void) {
  const release = useRef(() => {})
  useEffect(() => () => release.current(), [])

  return (rank: number, from: Place, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary) return
    release.current()
    const { pointerId, clientX: startX, clientY: startY, currentTarget: token } = event
    let dragging = false

    const onMove = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) return
      const x = moved.clientX - startX
      const y = moved.clientY - startY
      if (!dragging && Math.hypot(x, y) <= DRAG_SLOP_PX) return
      dragging = true
      token.style.transform = `translate(${x}px, ${y}px)`
    }
    const onUp = (released: PointerEvent) => {
      if (released.pointerId !== pointerId) return
      release.current()
      if (!dragging) return
      swallowNextClick()
      const to = OTHER[from]
      if (columnAt(released.clientX, released.clientY) === to) move(rank, to)
    }
    const onCancel = (cancelled: PointerEvent) => {
      if (cancelled.pointerId === pointerId) release.current()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    release.current = () => {
      token.style.transform = ''
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      release.current = () => {}
    }
  }
}
