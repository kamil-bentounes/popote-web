import { useQueryClient } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { kitchenOptions, type Kitchen } from '../api/ressources/cooking-kitchen'
import { formatDuration } from '../recipes/format'
import { kitchen as kitchenTexts } from '../textes/kitchen'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { DressingStep } from './DressingStep'

const route = getRouteApi('/_connecte/cuisiner/session/$id/ranger')
const texts = kitchenTexts.cooked

/** En deçà, la durée réelle est celle du plan (« presque pile »). */
const ON_TIME_MIN = 5

/** La fin que l'écran de cuisine a vue (`finished`). */
type CookingEnd = NonNullable<Kitchen['finished']>

/**
 * Le rangement (spec du monde Cuisiner, § 12). Il s'ouvre sur « C'est cuit ! » quand l'écran de cuisine vient de voir la fin
 * (`finished`), une seule fois : l'écran gardé est oublié aussitôt, si bien qu'y revenir, ou recharger la page, ne le remontre pas.
 * Vient ensuite le dressage.
 */
export function StoringScreen() {
  const { id } = route.useParams()
  const queryClient = useQueryClient()
  const [finished, setFinished] = useState(() => {
    const read = queryClient.getQueryData(kitchenOptions(id, null).queryKey)
    return read?.kitchen.session_state === 'to_store' ? read.kitchen.finished : null
  })
  useEffect(() => queryClient.removeQueries({ queryKey: kitchenOptions(id, null).queryKey }), [queryClient, id])

  if (finished === null) return <DressingStep id={id} />
  return <Cooked finished={finished} onNext={() => setFinished(null)} />
}

/** « C'est cuit ! » (§ 11.6) : la durée réelle et l'écart au plan, sous les confettis (aucun en mouvement réduit). */
function Cooked({ finished, onNext }: { finished: CookingEnd; onNext: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [burst, setBurst] = useState({ count: 0, origin: { x: 0, y: 0 } })
  useEffect(() => {
    const box = heading.current?.getBoundingClientRect()
    // La coque porte le focus sur `data-focus-arrivee` à l'arrivée, parfois avant que cet écran soit monté : il le pose aussi lui-même.
    heading.current?.focus()
    // oxlint-disable-next-line react/set-state-in-effect -- le jet part du titre, mesuré une fois posé
    setBurst({ count: 1, origin: box === undefined ? { x: 0, y: 0 } : { x: box.left + box.width / 2, y: box.top + box.height / 2 } })
  }, [])

  return (
    <section className="flex min-h-[70dvh] flex-col items-center justify-center gap-5 text-center">
      <h2 ref={heading} tabIndex={-1} data-focus-arrivee className="titre text-titre-xl">
        {texts.title}
      </h2>
      <p className="text-titre-s">{texts.line(formatDuration(finished.real_min), gapOf(finished.delta_min))}</p>
      <Button variant="jaune" onClick={onNext}>
        {texts.next}
      </Button>
      <Confetti className="fixed z-30" declencheur={burst.count} origine={burst.origin} />
    </section>
  )
}

function gapOf(deltaMin: number): string {
  if (Math.abs(deltaMin) < ON_TIME_MIN) return texts.onTime
  return deltaMin < 0 ? texts.shorter(formatDuration(-deltaMin)) : texts.longer(formatDuration(deltaMin))
}
