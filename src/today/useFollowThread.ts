import { useEffect, useRef } from 'react'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import type { PopoteView } from './usePopoteView'

/**
 * Le fil suit ce qui s'y écrit (spec § 6) : le fil relu, la demande, les trois points, la réponse au fil de l'eau, la panne, le
 * bouton de la réponse et le repos amènent la vue au repère que la ref pose, au bout de ce qui doit rester en vue.
 */
export function useFollowThread({ thread, exchange, action, resting }: PopoteView) {
  const end = useRef<HTMLDivElement>(null)
  const reduced = useMouvementReduit()
  const messages = thread?.messages.length ?? 0
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: reduced ? 'instant' : 'smooth' })
  }, [messages, exchange, action, resting, reduced])
  return end
}
