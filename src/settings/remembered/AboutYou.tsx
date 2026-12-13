import type { UseQueryResult } from '@tanstack/react-query'
import { useId, useRef, type RefObject } from 'react'
import type { Fact } from '../../api/ressources/assistant-facts'
import type { Habit } from '../../api/ressources/all-habits'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { ConfirmForget, FactEditor, HabitEditor } from './AboutYouEditors'
import { EditableList } from './EditableList'
import { ALL, type AboutYouWriter } from './useAboutYouWriter'

const textes = settings.remembered.aboutYou

interface AboutYouProps {
  facts: UseQueryResult<Fact[]>
  habits: UseQueryResult<Habit[]>
  /** La bulle de l'écran parle déjà de vous : la partie dit alors sa propre phrase. */
  withIntro: boolean
  writer: AboutYouWriter
  announce: (phrase: string) => void
}

/**
 * « De toi » (spec § 7, critère 47) : les faits que Popote garde pour la personne seule et ses habitudes, chacun lisible, corrigeable et
 * oubliable, et « Tout oublier de moi ». L'API ne rend jamais ceux de l'autre membre. Chaque liste se lit à part : une lecture en échec le
 * dit à sa place, sans passer pour « rien d'appris ».
 */
export function AboutYou({ facts, habits, withIntro, writer, announce }: AboutYouProps) {
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const mine = facts.data?.filter((fact) => fact.scope === 'moi')
  const known = mine !== undefined && habits.data !== undefined
  const empty = known && mine.length === 0 && habits.data.length === 0
  const failed = facts.isError || habits.isError

  return (
    <section aria-labelledby={headingId} aria-busy={facts.isPending || habits.isPending} className="flex flex-col gap-4">
      <h2 ref={heading} id={headingId} tabIndex={-1} className="titre text-titre-s">
        {textes.title}
      </h2>
      {empty && <p>{textes.empty}</p>}
      {withIntro && !empty && (
        <p>
          <strong>{textes.intro.strong}</strong> {textes.intro.after}
        </p>
      )}
      {failed && (
        <div role="alert" className="bloc flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
          <p>{textes.readFailed}</p>
          <Button
            variant="jaune"
            size="petit"
            onClick={() => {
              if (facts.isError) void facts.refetch()
              if (habits.isError) void habits.refetch()
            }}
          >
            {settings.remembered.retry}
          </Button>
        </div>
      )}
      <FactList title={textes.facts} facts={mine ?? []} fallback={heading} writer={writer} announce={announce} />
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
      {known && !empty && <ForgetMe facts={mine} habits={habits.data} writer={writer} announce={announce} heading={heading} />}
    </section>
  )
}

interface FactListProps {
  title: string
  facts: readonly Fact[]
  fallback: RefObject<HTMLElement | null>
  writer: AboutYouWriter
  announce: (phrase: string) => void
}

/** Des faits, chacun écrit par le serveur : « De toi » ceux de la personne, « De vous » ceux du foyer. */
export function FactList({ title, facts, fallback, writer, announce }: FactListProps) {
  return (
    <EditableList
      title={title}
      items={facts}
      fallback={fallback}
      row={(fact) => <span>{fact.label}</span>}
      sheetTitle={(fact) => fact.label}
      editor={(fact, close) => <FactEditor thing={fact} writer={writer} announce={announce} close={close} />}
      onOpen={writer.dismiss}
    />
  )
}

interface ForgetMeProps {
  facts: readonly Fact[]
  habits: readonly Habit[]
  writer: AboutYouWriter
  announce: (phrase: string) => void
  heading: RefObject<HTMLHeadingElement | null>
}

/** « Tout oublier de moi », qui demande d'abord ; le focus va ensuite au titre de la partie, seule chose qui reste. */
function ForgetMe({ facts, habits, writer, announce, heading }: ForgetMeProps) {
  return (
    <>
      <ConfirmForget
        label={textes.forgetMe}
        question={textes.forgetMeConfirm.question}
        after={textes.forgetMeConfirm.after}
        yes={textes.forgetMeConfirm.yes}
        writer={writer}
        id={ALL}
        onForget={() =>
          writer.forgetMe(facts, habits, () => {
            announce(textes.forgotMe)
            heading.current?.focus()
          })
        }
      />
      {writer.failureOf(ALL) !== undefined && (
        <p role="alert" className="text-note text-erreur">
          {textes.forgetMeStopped}
        </p>
      )}
    </>
  )
}
