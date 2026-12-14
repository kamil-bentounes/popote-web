import { useEffect, useRef, useState } from 'react'
import { week as texts } from '../../textes/week'
import { Confetti } from '../../ui/Confetti'
import { Stamp } from '../../ui/Stamp'

const CELEBRATION_MS = 1200

/**
 * « Semaine prête » (§ 5.1) : le tampon se pose au-dessus de la barre « Parle-moi », les confettis partent de lui (aucun en mouvement
 * réduit), puis il s'en va : posé pour de bon, il cacherait le bas de la semaine. La pause laisse lire le tampon.
 */
export function WeekReady() {
  const stampRef = useRef<HTMLDivElement>(null)
  const [burst, setBurst] = useState({ count: 0, origin: { x: 0, y: 0 } })
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (burst.count === 0) return
    const timer = setTimeout(() => setGone(true), CELEBRATION_MS)
    return () => clearTimeout(timer)
  }, [burst.count])
  const arrive = () => {
    const box = stampRef.current?.getBoundingClientRect()
    setBurst({ count: 1, origin: box === undefined ? { x: 0, y: 0 } : { x: box.left + box.width / 2, y: box.top + box.height / 2 } })
  }
  return (
    <>
      {!gone && (
        <div ref={stampRef} className="pointer-events-none fixed right-6 bottom-[calc(--spacing(24)+env(safe-area-inset-bottom))] z-20 min-[900px]:right-96 min-[900px]:bottom-6">
          <Stamp className="bg-menthe" onArrive={arrive}>
            {texts.placement.stamp}
          </Stamp>
        </div>
      )}
      {/* Le calque couvre l'écran le temps du jet : les confettis volent au-dessus de la semaine, l'origine est celle du tampon. */}
      <Confetti className="fixed z-30" declencheur={burst.count} origine={burst.origin} />
    </>
  )
}
