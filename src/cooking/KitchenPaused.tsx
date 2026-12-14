import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { cookingStateOptions } from '../api/ressources/cooking'
import { StrongPhrase } from '../budget/StrongPhrase'
import { useEnLigne } from '../etats/reseau'
import { kitchen } from '../textes/kitchen'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { useServerClock } from './useServerClock'

const texts = kitchen.paused

/** Au-delà, la bulle demande « On reprend, ou on arrête ? » (§ 11.6). */
const LONG_PAUSE_MS = 24 * 60 * 60_000

interface KitchenPausedProps {
  id: string
  /** L'heure du serveur à la lecture de l'écran, et l'instant de cette lecture (`KitchenRead`). */
  serverNow: string
  readAt: number
  busy: boolean
  /** « Je suis là ! » vient d'être noté : la pause le dit, en haut de l'écran, à la place de sa phrase. */
  back: boolean
  onResume: () => void
  onStop: () => void
}

/**
 * La session en pause pour tout le monde (spec du monde Cuisiner, § 11.6), à la place des cartes : les minuteurs continuent, et
 * sonnent. L'écran ne dit pas depuis quand : c'est la bulle du monde (`/cooking/state`) qui le sait, tant que la pause est ce qu'elle dit.
 * « Reprendre » et « Arrêter la session » demandent le réseau : sans lui, ils ne sont pas offerts.
 */
export function KitchenPaused({ id, serverNow, readAt, busy, back, onResume, onStop }: KitchenPausedProps) {
  const online = useEnLigne()
  const since = useQuery({
    ...cookingStateOptions,
    select: ({ bubble }) => (bubble.situation === 'paused' && bubble.session_id === id ? bubble.since : null),
  }).data
  const now = useServerClock(serverNow, readAt)
  const long = since != null && now - Date.parse(since) > LONG_PAUSE_MS
  // Les cartes s'en vont, sous le doigt peut-être : le focus va à ce que dit la pause plutôt qu'au début de la page.
  const said = useRef<HTMLParagraphElement>(null)
  useEffect(() => said.current?.focus(), [])
  // « Je suis là ! » s'en va avec l'arrivée : le focus va au retour plutôt qu'au début de la page.
  useEffect(() => {
    if (back) said.current?.focus()
  }, [back])

  return (
    <section aria-label={texts.label} className="flex flex-col gap-3">
      <Bubble ref={said} tabIndex={-1} className="text-texte">
        <StrongPhrase phrase={back ? texts.back : long ? texts.long : texts.said} />
      </Bubble>
      {online && (
        <div className="flex flex-wrap gap-2.5">
          <Button variant="jaune" busy={busy} onClick={onResume}>
            {texts.resume}
          </Button>
          <Button variant="blanc" onClick={onStop}>
            {kitchen.end.stop}
          </Button>
        </div>
      )}
    </section>
  )
}
