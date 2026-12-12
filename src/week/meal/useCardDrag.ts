import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { MealTarget } from './useMealChange'

/** En deçà, le pointeur n'a pas bougé : c'est un toucher, qui ouvre la feuille. Au-delà, la souris emporte la carte, le doigt fait défiler. */
const DRAG_SLOP_PX = 8
/** Le doigt posé sans bouger ce temps-là prend la carte : avant, il fait défiler la page. */
export const LONG_PRESS_MS = 350

interface Press {
  pointerId: number
  touch: boolean
  x: number
  y: number
  from: MealTarget
  carrying: boolean
}

/** La cible « Mettre ici » sous le pointeur ; la carte emportée n'en est pas une (elle ne reçoit pas le pointeur). */
const targetAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-move-target]') ?? null

/** La carte emportée se pose sous le pointeur. */
function follow(card: HTMLElement, { x, y }: Press) {
  card.style.transform = `translate(${x}px, ${y}px)`
}

/** Le navigateur fait suivre le lâcher d'un clic sur ce qui était sous le pointeur : il ne doit pas ouvrir une feuille. */
function swallowNextClick() {
  const swallow = (click: MouseEvent) => {
    click.preventDefault()
    click.stopPropagation()
  }
  window.addEventListener('click', swallow, { capture: true, once: true })
  window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
}

/**
 * Glisser une carte sur un autre repas (§ 5.2), l'équivalent au pointeur de « Déplacer » puis « Mettre ici ». La souris prend la carte
 * dès qu'elle bouge ; le doigt, après un appui long, pour que la page défile encore sous le doigt qui passe. Prise, la carte suit le
 * pointeur, et chaque repas visé montre sa cible ; lâchée sur l'une, c'est comme la toucher, ailleurs elle revient à sa ligne. `moving` :
 * une carte se déplace. `pickUp` refuse de prendre la carte pendant qu'une écriture part : le geste s'arrête.
 */
export function useCardDrag({ moving, pickUp, putBack }: { moving: boolean; pickUp: (from: MealTarget) => boolean; putBack: () => void }) {
  const press = useRef<Press | null>(null)
  const carriedCard = useRef<HTMLElement | null>(null)
  const release = useRef(() => {})
  // Ce qui porte la carte : le doigt la cache, elle se montre au-dessus de lui.
  const [carrying, setCarrying] = useState<'pointer' | 'finger' | null>(null)
  const [over, setOver] = useState<string | null>(null)
  // Les écouteurs vivent le temps d'un geste : ils doivent voir la carte prise entre-temps, que `putBack` remet à sa ligne.
  const latest = useRef({ pickUp, putBack })
  useEffect(() => {
    latest.current = { pickUp, putBack }
  })

  const stop = useCallback(() => {
    press.current = null
    release.current()
    release.current = () => {}
  }, [])
  const end = () => {
    stop()
    setCarrying(null)
    setOver(null)
  }
  useEffect(() => stop, [stop])
  // Plus rien ne se déplace pendant qu'on porte la carte (Échap) : elle tombe, le geste s'arrête.
  if (carrying !== null && !moving) {
    setCarrying(null)
    setOver(null)
  }
  useEffect(() => {
    if (!moving && press.current?.carrying) stop()
  }, [moving, stop])

  const grab = (from: MealTarget, event: ReactPointerEvent) => {
    if (event.button !== 0 || !event.isPrimary || press.current !== null) return
    const current: Press = { pointerId: event.pointerId, touch: event.pointerType === 'touch', x: event.clientX, y: event.clientY, from, carrying: false }
    press.current = current
    const carry = () => {
      if (!latest.current.pickUp(from)) return end()
      current.carrying = true
      setCarrying(current.touch ? 'finger' : 'pointer')
    }
    const timer = current.touch ? window.setTimeout(carry, LONG_PRESS_MS) : undefined

    const onMove = (moved: PointerEvent) => {
      if (moved.pointerId !== current.pointerId) return
      if (!current.carrying) {
        if (Math.hypot(moved.clientX - current.x, moved.clientY - current.y) <= DRAG_SLOP_PX) return
        if (current.touch) return end()
        carry()
      }
      current.x = moved.clientX
      current.y = moved.clientY
      if (carriedCard.current !== null) follow(carriedCard.current, current)
      setOver(targetAt(current.x, current.y)?.dataset.moveTarget ?? null)
    }
    const onUp = (released: PointerEvent) => {
      if (released.pointerId !== current.pointerId) return
      if (current.carrying) {
        const target = targetAt(released.clientX, released.clientY)
        if (target !== null) target.click()
        else latest.current.putBack()
        swallowNextClick()
      }
      end()
    }
    const onCancel = (cancelled: PointerEvent) => {
      if (cancelled.pointerId !== current.pointerId) return
      if (current.carrying) latest.current.putBack()
      end()
    }
    // Une fois la carte prise, le doigt ne fait plus défiler la page ni n'ouvre le menu de l'appui long. Ces évènements vont à ce que
    // le doigt a touché d'abord, même quand la prise de la carte l'a retiré de la page (la ligne cesse d'être un bouton) : ils ne
    // remontent plus jusqu'à la fenêtre, on les écoute là.
    const touched = event.target
    const hold = (held: Event) => {
      if (current.carrying) held.preventDefault()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    touched.addEventListener('touchmove', hold, { passive: false })
    touched.addEventListener('contextmenu', hold)
    release.current = () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      touched.removeEventListener('touchmove', hold)
      touched.removeEventListener('contextmenu', hold)
    }
  }

  /** La carte emportée se pose sous le pointeur dès qu'elle paraît. */
  const carriedCardRef = useCallback((card: HTMLElement | null) => {
    carriedCard.current = card
    if (card !== null && press.current !== null) follow(card, press.current)
  }, [])

  return { grab, carrying, over, carriedCardRef }
}
