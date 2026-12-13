import { useId } from 'react'
import { kitchen as texts } from '../textes/kitchen'
import { classes } from '../ui/classes'
import { Horloge } from '../ui/icones'
import { timerName } from './kitchenPhrases'
import { isRinging, type ShownTimer } from './shownTimers'
import { useServerClock } from './useServerClock'

/** « 24:10 », « 1:05:00 » : le reste, à la seconde entière au-dessus, jamais négatif. */
function formatRemaining(endsAt: number, now: number): { shown: string; iso: string } {
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1_000))
  const [hours, minutes, rest] = [Math.floor(seconds / 3_600), Math.floor((seconds % 3_600) / 60), seconds % 60]
  const pad = (value: number) => String(value).padStart(2, '0')
  return {
    shown: hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`,
    iso: `PT${hours}H${minutes}M${rest}S`,
  }
}

interface KitchenTimersProps {
  timers: readonly ShownTimer[]
  /** L'heure du serveur à la dernière lecture de l'écran, et l'instant de cette lecture sur l'horloge monotone (`useServerClock`). */
  serverNow: string
  readAt: number
  titleOf: (recipeId: string) => string
}

/**
 * « Pendant ce temps » (§ 11.1) : les minuteurs en cours, le premier à finir d'abord ; sans minuteur, la place où ils viendront. Un
 * « Sorti » ou un « + 5 min » qui attend le réseau le dit (« En attente. ») : sous la fin qu'il donnera, ou à la place du reste quand
 * elle ne se sait pas encore.
 */
export function KitchenTimers({ timers, serverNow, readAt, titleOf }: KitchenTimersProps) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="titre ps-0.5 text-tampon text-nuit-texte">
        {texts.meanwhile}
      </h2>
      {timers.length === 0 ? (
        <p className="grid min-h-14 place-items-center rounded-bouton border-[3px] border-dashed border-nuit-trait px-4 text-center text-note text-nuit-discret">
          {texts.noTimer}
        </p>
      ) : (
        <TimerList timers={timers} serverNow={serverNow} readAt={readAt} titleOf={titleOf} headingId={headingId} />
      )}
    </section>
  )
}

function TimerList({ timers, serverNow, readAt, titleOf, headingId }: KitchenTimersProps & { headingId: string }) {
  const now = useServerClock(serverNow, readAt)
  return (
    // oxlint-disable-next-line jsx-a11y/no-redundant-roles -- WebKit retire la sémantique d'une liste sans puces : le rôle la garde
    <ul role="list" aria-labelledby={headingId} className="flex flex-wrap gap-2.5">
      {timers.map((shown) => {
        const { timer, endsAt, waits, silenced } = shown
        const ringing = isRinging(shown, now)
        const remaining = formatRemaining(endsAt, now)
        return (
          <li
            key={timer.id}
            className={classes(
              'flex min-h-15.5 min-w-0 flex-auto items-center gap-2.5 rounded-bouton border-[length:var(--trait)] border-encre py-2 ps-2 pe-3.5 text-encre shadow-nuit-petit',
              ringing ? 'bg-tomate-pale' : 'bg-jaune-pale',
            )}
          >
            <Horloge className="size-6 shrink-0" />
            <span className="flex min-w-0 flex-col leading-[1.1]">
              <small className="text-note break-words">{timerName(timer, titleOf)}</small>
              {ringing ? (
                <strong className="titre text-repere">{texts.ringing}</strong>
              ) : silenced ? (
                <span className="titre text-tampon">{texts.queued}</span>
              ) : (
                <time dateTime={remaining.iso} className="titre text-repere tabular-nums">
                  {remaining.shown}
                </time>
              )}
              {waits && !silenced && <small className="text-note">{texts.queued}</small>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
