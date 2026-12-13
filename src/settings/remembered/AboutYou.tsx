import type { UseQueryResult } from '@tanstack/react-query'
import { useId, useRef } from 'react'
import type { Habit } from '../../api/ressources/all-habits'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { HabitEditor } from './AboutYouEditors'
import { EditableList } from './EditableList'
import type { AboutYouWriter } from './useAboutYouWriter'

const textes = settings.remembered.aboutYou

interface AboutYouProps {
  habits: UseQueryResult<Habit[]>
  /** La bulle de l'écran parle déjà de vous : la partie dit alors sa propre phrase. */
  withIntro: boolean
  writer: AboutYouWriter
  announce: (phrase: string) => void
}

/**
 * « De toi » (spec § 7, critère 47) : ce que Popote sait de la personne seule, chaque chose lisible, corrigeable et oubliable. L'API ne
 * rend jamais ce qui est à l'autre membre. Une lecture en échec le dit à sa place, sans passer pour « rien d'appris ».
 */
export function AboutYou({ habits, withIntro, writer, announce }: AboutYouProps) {
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const empty = habits.data?.length === 0

  return (
    <section aria-labelledby={headingId} aria-busy={habits.isPending} className="flex flex-col gap-4">
      <h2 ref={heading} id={headingId} tabIndex={-1} className="titre text-titre-s">
        {textes.title}
      </h2>
      {empty && <p>{textes.empty}</p>}
      {withIntro && !empty && (
        <p>
          <strong>{textes.intro.strong}</strong> {textes.intro.after}
        </p>
      )}
      {habits.isError && (
        <div role="alert" className="bloc flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
          <p>{textes.readFailed}</p>
          <Button variant="jaune" size="petit" onClick={() => void habits.refetch()}>
            {settings.remembered.retry}
          </Button>
        </div>
      )}
      <EditableList
        title={textes.habits}
        items={habits.data ?? []}
        fallback={heading}
        row={(habit) => (
          <>
            <strong>{habit.name}</strong>
            <small className="text-note text-gris">{textes.habitItems(habit.items)}</small>
          </>
        )}
        sheetTitle={(habit) => habit.name}
        editor={(habit, close) => <HabitEditor thing={habit} writer={writer} announce={announce} close={close} />}
        onOpen={writer.dismiss}
      />
    </section>
  )
}
