import { useEffect, useState } from 'react'
import type { PlanTimeline } from '../api/ressources/plan'
import { StrongPhrase } from '../budget/StrongPhrase'
import { formatDuration } from '../recipes/format'
import { plan as texts } from '../textes/plan'
import { Enter } from '../ui/Enter'
import { chiffreDescendu, FIN_DU_CHIFFRE } from '../ui/mouvement'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { formatTime } from './phrases'
import { comparedMinutes } from './planPhrases'

/** Ce que le plan a gagné, sous la bulle, une phrase après l'autre (§ 10.2). */
export function Gained({ phrases }: { phrases: readonly string[] }) {
  if (phrases.length === 0) return null
  return (
    <ul aria-label={texts.gained.label} className="flex flex-col gap-2">
      {phrases.map((phrase, rank) => (
        <Enter key={phrase} as="li" rang={rank + 1} className="bloc px-4 py-3 text-texte break-words">
          {phrase}
        </Enter>
      ))}
    </ul>
  )
}

/** Le temps en cuisine en grand, qui descend du temps « l'une après l'autre », et l'heure de fin si on commence maintenant. */
export function Summary({ timeline }: { timeline: PlanTimeline }) {
  return (
    <div className="bloc flex flex-col gap-1 px-5 py-4">
      {/* La bulle dit déjà ce temps : le chiffre qui descend n'est qu'à voir. */}
      <BigNumber from={comparedMinutes(timeline)} to={timeline.leave_min} />
      <p className="text-texte">
        <StrongPhrase phrase={texts.finish(formatTime(timeline.finish_at))} />
      </p>
    </div>
  )
}

function BigNumber({ from, to }: { from: number | null; to: number }) {
  const reduit = useMouvementReduit()
  const start = reduit ? null : from
  const [minutes, setMinutes] = useState(start ?? to)
  useEffect(() => {
    if (start === null) return
    const begun = performance.now()
    const frame = { id: 0 }
    const tick = (now: number) => {
      const elapsed = now - begun
      setMinutes(chiffreDescendu(start, to, elapsed))
      if (elapsed < FIN_DU_CHIFFRE) frame.id = requestAnimationFrame(tick)
    }
    frame.id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame.id)
  }, [start, to])
  return (
    <p aria-hidden="true" className="titre text-titre-xl">
      {formatDuration(start === null ? to : minutes)}
    </p>
  )
}

/** Le goulot (§ 10.2) : l'appareil qui retient la fin ; la carte ouvre son réglage. */
export function Bottleneck({ bottleneck, open }: { bottleneck: NonNullable<PlanTimeline['bottleneck']>; open: (code: string) => void }) {
  return (
    <button type="button" onClick={() => open(bottleneck.appliance)} className="bloc px-4 py-3 text-left text-texte">
      <StrongPhrase phrase={texts.bottleneck(bottleneck.appliance, bottleneck.places_plus_one, formatDuration(bottleneck.gain_minutes))} />
    </button>
  )
}
