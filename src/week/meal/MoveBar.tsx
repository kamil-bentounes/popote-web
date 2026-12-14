import { useEffect } from 'react'
import { week as texts } from '../../textes/week'
import { ABOVE_POPOTE, LEFT_OF_POPOTE } from '../../today/popote-clearance'
import { Button } from '../../ui/Button'
import type { MealChangeState } from './useMealChange'
import { WriteLine } from './WriteLine'

/**
 * Le temps de toucher le repas visé, en bas de l'écran : « Annuler » (Échap aussi), et ce que devient le déplacement parti. Parti, il
 * ne s'annule plus : sa réponse arrive, même après le retour du réseau.
 */
export function MoveBar({ change, onCancel }: { change: MealChangeState; onCancel: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Une feuille ouverte par-dessus (« … ») prend Échap pour elle : elle se ferme, et on choisit encore.
      if (event.key === 'Escape' && document.querySelector('dialog[open]') === null) onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div className={`bloc fixed inset-x-3.5 ${ABOVE_POPOTE} ${LEFT_OF_POPOTE} z-20 mx-auto flex max-w-140 flex-wrap items-center gap-2.5 p-2.5`}>
      <Button variant="blanc" size="petit" pause={change.busy} onClick={onCancel}>
        {texts.meal.moveCancel}
      </Button>
      <WriteLine change={change} />
    </div>
  )
}
