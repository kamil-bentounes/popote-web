import { useEffect, useRef, type RefObject } from 'react'
import { budgetSettings } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'

/**
 * Une ligne des réglages que l'API n'a pas rendue : elle le dit, et se relit à la demande. Relue, elle part avec son « Réessayer » :
 * le focus va alors à `focusAfter`, ce qui la remplace, plutôt que de retomber sur la page.
 */
export function ReadFailure({ text, onRetry, focusAfter }: { text: string; onRetry: () => void; focusAfter?: RefObject<HTMLElement | null> }) {
  // Seul « Réessayer » déplace le focus : une relecture d'arrière-plan qui réussit ne le prend à personne.
  const retried = useRef(false)
  // Le nettoyage d'un effet passif tourne une fois le remplaçant posé, sa référence comprise.
  useEffect(
    () => () => {
      if (retried.current && document.activeElement === document.body) focusAfter?.current?.focus()
    },
    [focusAfter],
  )
  const retry = () => {
    retried.current = true
    onRetry()
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p>{text}</p>
      <Button variant="jaune" size="petit" onClick={retry}>
        {budgetSettings.retry}
      </Button>
    </div>
  )
}
