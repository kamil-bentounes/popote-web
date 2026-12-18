import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Navigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { sessionOptions } from '../api/ressources/cooking'
import { dressingOptions } from '../api/ressources/cooking-dressing'
import { kitchenOptions, type Kitchen } from '../api/ressources/cooking-kitchen'
import { storingKey } from '../api/ressources/cooking-storing'
import { formatDuration } from '../recipes/format'
import { kitchen as kitchenTexts } from '../textes/kitchen'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { DressingStep } from './DressingStep'
import { StoredEnd, type Stored } from './StoredEnd'

const route = getRouteApi('/_connecte/cuisiner/session/$id/ranger')
const texts = kitchenTexts.cooked

/** En deçà, la durée réelle est celle du plan (« presque pile »). */
const ON_TIME_MIN = 5

/** La fin que l'écran de cuisine a vue (`finished`). */
type CookingEnd = NonNullable<Kitchen['finished']>

/**
 * Le rangement (spec du monde Cuisiner, § 12). Il s'ouvre sur « C'est cuit ! » quand l'écran de cuisine vient de voir la dernière
 * étape faite (`finished`, toutes les étapes faites), une seule fois : l'écran gardé est oublié aussitôt, si bien qu'y revenir, ou
 * recharger la page, ne le remontre pas. Un arrêt, ou « Terminer quand même », laisse des étapes pas faites : rien à fêter, on dresse.
 * Viennent ensuite le dressage et le rangement, puis la fin de ce qu'il a rangé. Une session rangée sans lui (l'autre téléphone, une
 * adresse rouverte) n'a plus rien à ranger : il mène à l'entrée du monde. Pendant « C'est cuit ! », l'écran relit le dressage comme au
 * rangement : rangée par l'autre, la session passe à l'étape qui dit ce qu'il a rangé.
 */
export function StoringScreen() {
  const { id } = route.useParams()
  const queryClient = useQueryClient()
  const state = useQuery(sessionOptions(id)).data?.state
  const [stored, setStored] = useState<Stored | null>(null)
  // Relue rangée pendant son « Tout ranger » (une réponse perdue qui se renvoie), la session attend la réponse pour montrer la fin.
  const storing = useIsMutating({ mutationKey: storingKey(id) }) > 0
  const [finished, setFinished] = useState(() => {
    const kitchen = queryClient.getQueryData(kitchenOptions(id, null).queryKey)?.kitchen
    if (kitchen?.session_state !== 'to_store' || kitchen.progress.done < kitchen.progress.total) return null
    return kitchen.finished
  })
  useEffect(() => queryClient.removeQueries({ queryKey: kitchenOptions(id, null).queryKey }), [queryClient, id])
  const cooked = finished !== null
  const storedWhileCooked =
    useQuery({ ...dressingOptions(id), enabled: cooked, select: (read) => read.dressing.stored !== null }).data === true || state === 'stored'

  if (stored !== null) return <StoredEnd id={id} stored={stored} />
  if (state === 'stored' && !storing && !cooked) return <Navigate to="/cuisiner" replace />
  if (!cooked || storedWhileCooked) return <DressingStep id={id} onStored={setStored} />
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
