import { useQueryClient } from '@tanstack/react-query'
import { useId, useRef } from 'react'
import { pushSettingsOptions, useSetPushSetting, type PushWorld } from '../api/ressources/push'
import { phraseDErreur } from '../etats/phrase-erreur'
import { notifications as textes } from '../textes/notifications'
import { Block } from '../ui/Block'
import { Switch } from '../ui/Switch'

// L'ordre de l'écran (spec § 6), quel que soit celui de l'API
const SUBJECT_ORDER: readonly PushWorld[] = ['fridge', 'week', 'budget', 'household']

export interface SubjectSetting {
  world: PushWorld
  enabled: boolean
}

/** Les quatre sujets à interrupteur, chacun avec ses exemples, puis la cuisine, qui prévient toujours pendant une session. */
export function Subjects({ settings }: { settings: readonly SubjectSetting[] }) {
  const headingId = useId()
  const ordered = [...settings].sort((left, right) => SUBJECT_ORDER.indexOf(left.world) - SUBJECT_ORDER.indexOf(right.world))
  return (
    <Block as="section" aria-labelledby={headingId} className="flex flex-col px-4 pt-3 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.subjectsHeading}
      </h2>
      {ordered.map((setting) => (
        <SubjectRow key={setting.world} {...setting} />
      ))}
      {/* Pas d'interrupteur : un minuteur qu'on couperait sans le savoir n'a pas de sens (« Cuisiner », § 16) */}
      <div className="reglage">
        <div>
          <p>
            <strong>{textes.kitchen.strong}</strong>
            {textes.kitchen.rest}
          </p>
          <small>
            <Examples examples={textes.kitchen.examples} />
          </small>
        </div>
      </div>
    </Block>
  )
}

/** Un sujet : il ne bascule qu'à la réponse de l'API, et dit « En attente. » d'ici là. */
function SubjectRow({ world, enabled }: SubjectSetting) {
  const queryClient = useQueryClient()
  const write = useSetPushSetting()
  // L'état de l'écriture n'est vu qu'au rendu suivant : deux appuis dans le même instant liraient tous deux « rien ne part »
  const attempt = useRef<AbortController>(undefined)
  const subject = textes.subjects[world]

  const toggle = (wanted: boolean) => {
    if (attempt.current !== undefined) return
    const controller = new AbortController()
    attempt.current = controller
    write.mutate(
      { world, enabled: wanted, signal: controller.signal },
      {
        onSettled: () => {
          if (attempt.current === controller) attempt.current = undefined
        },
      },
    )
  }

  // L'API a pu écrire avant l'abandon : l'écran relit ce qu'elle garde
  const cancel = () => {
    attempt.current?.abort()
    attempt.current = undefined
    write.reset()
    void queryClient.invalidateQueries({ queryKey: pushSettingsOptions.queryKey })
  }

  return (
    <>
      <Switch
        label={subject.label}
        description={
          <>
            <Examples examples={subject.examples} />
            {world === 'budget' && !enabled && <span className="block">{textes.bankStillWarns}</span>}
          </>
        }
        checked={enabled}
        pending={write.isPending}
        onToggle={toggle}
        onCancel={cancel}
      />
      {write.isError && (
        <p role="alert" className="text-note text-erreur">
          {phraseDErreur(write.error).phrase}
        </p>
      )}
    </>
  )
}

/** Un exemple par ligne, entre des guillemets que l'espace insécable garde collés à lui. */
function Examples({ examples }: { examples: readonly string[] }) {
  return examples.map((example) => (
    <span key={example} className="block">
      {`«\u00a0${example}\u00a0»`}
    </span>
  ))
}

/** « Ne pas déranger », fixe, et ce que devient chaque rappel dû pendant la plage. */
export function QuietHours() {
  const captionId = useId()
  return (
    <Block className="flex flex-col gap-2 px-4 py-3">
      <p>
        <strong>{textes.quietHours}</strong>
      </p>
      <p className="text-note text-gris">{textes.quietHoursDetail}</p>
      <details>
        <summary id={captionId} className="lien inline-flex min-h-11 items-center">
          {textes.reminders.summary}
        </summary>
        {/* Le halo de l'anneau du résumé (11 px) passerait sur l'en-tête du tableau. */}
        <table aria-labelledby={captionId} className="mt-3 text-note">
          <thead>
            <tr>
              <th scope="col" className="pr-3 text-left">
                {textes.reminders.reminder}
              </th>
              <th scope="col" className="text-left">
                {textes.reminders.atNight}
              </th>
            </tr>
          </thead>
          <tbody>
            {textes.reminders.rows.map(([reminder, atNight]) => (
              <tr key={reminder} className="border-t border-filet align-top">
                <td className="py-1 pr-3">{reminder}</td>
                <td className="py-1">{atNight}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Block>
  )
}
