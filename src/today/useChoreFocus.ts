import { useEffect, useRef, type RefObject } from 'react'
import type { ChoreStep } from './useChore'

/**
 * § 12 : le bouton qui vient d'être touché est retiré, le focus ne doit pas tomber sur la page. « Annuler », l'attente et la chose
 * revenue prennent le focus ; une confirmation sans bouton le donne à la bulle, qui l'annonce. Quand la bulle passe à la chose
 * suivante, le focus resté sur elle (ou perdu avec son bouton) va au bouton de la suivante ; parti ailleurs, il y reste.
 */
export function useChoreFocus(step: ChoreStep | null, bubble: RefObject<HTMLElement | null>, said: RefObject<HTMLElement | null>, action: RefObject<HTMLElement | null>) {
  const previous = useRef(step)
  useEffect(() => {
    const before = previous.current
    previous.current = step
    if (step === before) return
    const focused = document.activeElement
    const lost = focused === null || focused === document.body || bubble.current?.contains(focused) === true
    let target: HTMLElement | null = null
    if (step?.name === 'resolved') target = step.resolutionId === null ? said.current : action.current
    else if (step?.name === 'too-late') target = said.current
    else if (step?.name === 'undone' || step?.name === 'pending' || (step === null && lost)) target = action.current ?? said.current
    target?.focus()
  }, [step, bubble, said, action])
}
