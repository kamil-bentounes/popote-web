import * as m from 'motion/react-m'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { kitchen as texts } from '../textes/kitchen'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { focusLost } from '../ui/focus'
import { Bell } from '../ui/icones'
import { variantesCloche, variantesSecousse } from '../ui/mouvement'
import { Pot } from '../ui/Pot'
import { Sun } from '../ui/Sun'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { ringAlarm, unlockAlarmSound } from './alarmSound'
import { alarmAnswer, alarmPhrase, timerName } from './kitchenPhrases'
import { isExtendable, isRinging, type ShownTimer } from './shownTimers'
import { useServerClock } from './useServerClock'

/** Une alarme resonne chaque minute pendant ce temps, puis reste affichée sans bruit (§ 11.3). */
const REMINDER_MINUTES = 10

interface KitchenAlarmsProps {
  timers: readonly ShownTimer[]
  /** L'heure du serveur à la dernière lecture de l'écran, et l'instant de cette lecture sur l'horloge monotone (`useServerClock`). */
  serverNow: string
  readAt: number
  titleOf: (recipeId: string) => string
  onOut: (timerId: string) => void
  onPlus5: (timerId: string) => void
  /** La dernière alarme part sans focus à rendre : ouverte pendant la sonnerie (une notification, un rechargement). */
  onLeftWithoutFocus: () => void
}

interface Alarm {
  shown: ShownTimer
  /** Un minuteur relancé (« + 5 min ») qui resonne est une nouvelle alarme : elle se redit et resonne. */
  key: string
  minute: number
  forgotten: boolean
}

/**
 * L'alarme des minuteurs à zéro (§ 11.3) : plein écran jaune, la marmite qui secoue sa cloche, le plus ancien en haut. Un `<dialog>`
 * modal qu'Échap ne ferme pas : seuls « Sorti » (« Vu » quand rien n'est à sortir) et « + 5 min » répondent, et le geste la fait partir
 * sans attendre l'API ; un repos ou un préchauffage, que l'API ne rallonge plus, n'a que le premier. En partant, elle rend le focus là
 * où il était. Elle suit l'heure du serveur sur l'horloge monotone : elle sonne à l'heure sans réseau, même si l'heure du téléphone
 * change (§ 19). Elle resonne chaque minute pendant 10 minutes, puis reste affichée en rouge clair et dit depuis quand le plat attend.
 *
 * Le dialogue reste monté : `showModal()` et `close()` le suivent, et sa région `alert` existe avant d'être remplie, ce qui la fait
 * annoncer, une fois par alarme. Un navigateur ne joue un son qu'après un geste : le moindre appui sur l'écran débloque le son.
 */
export function KitchenAlarms({ timers, serverNow, readAt, titleOf, onOut, onPlus5, onLeftWithoutFocus }: KitchenAlarmsProps) {
  const now = useServerClock(serverNow, readAt)
  const reduced = useMouvementReduit()
  const dialog = useRef<HTMLDialogElement>(null)
  const firstOut = useRef<HTMLButtonElement>(null)
  const rung = useRef(new Set<string>())
  const [announced, setAnnounced] = useState<readonly { key: string; said: string }[]>([])

  const alarms: Alarm[] = timers
    .filter((shown) => isRinging(shown, now))
    .sort((first, second) => first.endsAt - second.endsAt)
    .map((shown) => {
      const minute = Math.floor((now - shown.endsAt) / 60_000)
      return { shown, key: `${shown.timer.id}@${shown.endsAt}`, minute, forgotten: minute >= REMINDER_MINUTES }
    })
  const ringing = alarms.length > 0
  const allForgotten = ringing && alarms.every((alarm) => alarm.forgotten)
  // Une seule chaîne pour les effets : le tableau change à chaque seconde, elles seulement quand une alarme arrive, part ou change de minute.
  const keys = alarms.map((alarm) => alarm.key).join(' ')
  const reminders = alarms
    .filter((alarm) => !alarm.forgotten)
    .map((alarm) => `${alarm.key}:${alarm.minute}`)
    .join(' ')

  useEffect(() => {
    document.addEventListener('pointerup', unlockAlarmSound, true)
    document.addEventListener('keydown', unlockAlarmSound, true)
    return () => {
      document.removeEventListener('pointerup', unlockAlarmSound, true)
      document.removeEventListener('keydown', unlockAlarmSound, true)
    }
  }, [])

  const leftWithoutFocus = useEffectEvent(onLeftWithoutFocus)
  useEffect(() => {
    const element = dialog.current
    if (element === null) return
    if (keys === '') {
      if (!element.open) return
      // `close()` rend le focus à ce qui l'avait avant `showModal()` : rien, pour une alarme déjà là à l'ouverture de la page.
      element.close()
      if (focusLost()) leftWithoutFocus()
      return
    }
    if (!element.open) element.showModal()
    // Un « Sorti » retire son alarme et son bouton : le focus revient au « Sorti » de la suivante.
    if (!element.contains(document.activeElement)) firstOut.current?.focus()
  }, [keys])

  useEffect(() => {
    const fresh = reminders.split(' ').filter((reminder) => reminder !== '' && !rung.current.has(reminder))
    if (fresh.length === 0) return
    for (const reminder of fresh) rung.current.add(reminder)
    ringAlarm()
  }, [reminders])

  // La région `alert` n'annonce que ce qui y arrive après l'ouverture du dialogue : une alarme y entre une fois, et en sort avec elle.
  const announce = useEffectEvent(() => {
    setAnnounced((current) => {
      const kept = current.filter((entry) => alarms.some((alarm) => alarm.key === entry.key))
      const added = alarms
        .filter((alarm) => !current.some((entry) => entry.key === alarm.key))
        .map((alarm) => ({ key: alarm.key, said: texts.alarm.said(alarmPhrase(alarm.shown.timer, titleOf)) }))
      return added.length === 0 && kept.length === current.length ? current : [...kept, ...added]
    })
  })
  // oxlint-disable-next-line react/set-state-in-effect -- la phrase n'entre dans la région qu'après `showModal()`, un effet de bord du DOM
  useEffect(() => announce(), [keys])

  return (
    <dialog
      ref={dialog}
      aria-label={texts.alarm.label}
      onCancel={(event) => event.preventDefault()}
      // Fermé sans `cancel` annulable (Échap sans geste récent) : il se rouvre tant qu'un minuteur sonne.
      onClose={(event) => {
        if (keys !== '') event.currentTarget.showModal()
      }}
      className={classes(
        'fixed inset-0 m-0 h-dvh max-h-none w-dvw max-w-none overflow-clip text-encre',
        allForgotten ? 'bg-tomate-pale' : 'bg-jaune',
      )}
    >
      {ringing && (
        <>
          {!allForgotten && <Sun />}
          <div className="relative z-10 mx-auto flex h-full w-full max-w-180 flex-col items-center gap-5 overflow-y-auto px-4 py-8">
            <AlarmPot alarms={alarms} reduced={reduced} />
            {!allForgotten && <h2 className="titre text-titre-l">{texts.alarm.dring}</h2>}
            <ul className="flex w-full flex-col gap-4">
              {alarms.map((alarm, index) => {
                const { timer } = alarm.shown
                const name = timerName(timer, titleOf)
                const titles = timer.recipe_ids.map(titleOf)
                return (
                  <li
                    key={alarm.key}
                    className="flex flex-col gap-3 rounded-bloc border-[length:var(--trait)] border-encre bg-papier p-4 shadow-dur"
                  >
                    <p className="titre text-titre-s">
                      {alarm.forgotten ? texts.alarm.waitsSince(titles, timer.appliance, alarm.minute) : alarmPhrase(timer, titleOf)}
                    </p>
                    <div className="flex flex-wrap gap-2.5">
                      <Button
                        ref={index === 0 ? firstOut : undefined}
                        aria-label={texts.alarm.of(alarmAnswer(timer), name)}
                        onClick={() => onOut(timer.id)}
                      >
                        {alarmAnswer(timer)}
                      </Button>
                      {isExtendable(timer) && (
                        <Button variant="blanc" aria-label={texts.alarm.of(texts.alarm.plus5, name)} onClick={() => onPlus5(timer.id)}>
                          {texts.alarm.plus5}
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </>
      )}
      <div role="alert" className="sr-seul">
        {announced.map((entry) => (
          <p key={entry.key}>{entry.said}</p>
        ))}
      </div>
    </dialog>
  )
}

/** La marmite qui secoue sa cloche à chaque sonnerie ; inquiète, immobile, quand plus rien ne sonne. */
function AlarmPot({ alarms, reduced }: { alarms: readonly Alarm[]; reduced: boolean }) {
  const forgotten = alarms.every((alarm) => alarm.forgotten)
  // La clé change à chaque rappel : la cloche et la marmite rejouent leur mouvement avec le son.
  const replay = forgotten ? 'silence' : alarms.map((alarm) => `${alarm.key}:${alarm.minute}`).join(' ')
  return (
    <div className="relative">
      <m.span key={`marmite ${replay}`} className="block" {...(forgotten ? {} : variantesSecousse(reduced))}>
        <Pot etat={forgotten ? 'inquiet' : 'parole'} className="size-32" />
      </m.span>
      {!forgotten && (
        <m.span key={`cloche ${replay}`} data-cloche="" className="absolute -top-2 -right-6 block origin-top" {...variantesCloche(reduced)}>
          <Bell className="size-12" />
        </m.span>
      )}
    </div>
  )
}
