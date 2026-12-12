import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { useWeek } from '../api/ressources/week'
import { StrongPhrase } from '../budget/StrongPhrase'
import { week as texts } from '../textes/week'
import { Bubble } from '../ui/Bubble'
import { Enter } from '../ui/Enter'
import { Ground } from '../ui/Ground'
import { Fleche } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { classes } from '../ui/classes'
import { dayHeadingId, offsetFrom } from './days'
import { DayList } from './DayList'
import { DayStrip } from './DayStrip'
import { bubblePhrase } from './phrases'

/**
 * La semaine, en lecture (spec du monde Semaine et Frigo, § 5) : Popote et sa bulle, le bandeau des jours, la liste des repas. Tout
 * vient de l'état que rend l'API, jusqu'au jour d'aujourd'hui et aux repas passés : l'écran ne compte rien. Avant la réponse, il pose
 * son décor et des formes vides, sans un repas.
 */
export function WeekScreen() {
  const { data: week } = useWeek()
  const reducedMotion = useMouvementReduit()
  const [onlyMe, setOnlyMe] = useState(false)
  const [pastOpen, setPastOpen] = useState(false)
  const shown = useMemo<ReadonlySet<string>>(
    () => new Set(week === undefined ? [] : onlyMe ? [week.me] : week.people.map((person) => person.person_id)),
    [week, onlyMe],
  )

  const pick = (day: string) => {
    // Un jour d'avant doit être dans la liste avant qu'on l'y amène.
    if (week !== undefined && offsetFrom(week.today, day) < 0 && !pastOpen) flushSync(() => setPastOpen(true))
    const heading = document.getElementById(dayHeadingId(day))
    heading?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' })
    heading?.focus({ preventScroll: true })
  }

  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun variant="ciel" />
      <Ground className="top-66" />
      <div className="mx-auto w-full max-w-180">
        <header className="relative z-10 flex items-center gap-2 px-4 pt-4">
          <Link to="/" aria-label={texts.backToHome} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11.5 bg-papier px-4 text-bouton font-extrabold shadow-dur-petit">{texts.heading}</h1>
          {week !== undefined && week.people.length > 1 && (
            <button
              type="button"
              aria-pressed={onlyMe}
              onClick={() => setOnlyMe((value) => !value)}
              className={classes('bouton bouton--petit ml-auto', onlyMe ? 'bouton--jaune' : 'bouton--blanc')}
            >
              {texts.onlyMe}
            </button>
          )}
        </header>
        <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat="repos" className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {week === undefined ? texts.loading : <StrongPhrase phrase={bubblePhrase(week)} />}
          </Bubble>
        </div>
        {week === undefined ? (
          <EmptyWeek />
        ) : (
          <>
            <Enter rang={0}>
              <DayStrip week={week} shown={shown} onPick={pick} />
            </Enter>
            <Enter rang={1}>
              <DayList week={week} shown={shown} pastOpen={pastOpen} onTogglePast={() => setPastOpen((open) => !open)} />
            </Enter>
          </>
        )}
        <p className="relative z-10 flex justify-center px-4 py-6">
          <Link to="/frigo" className="bouton bouton--blanc">
            {texts.seeFridge}
          </Link>
        </p>
      </div>
    </Screen>
  )
}

/** Les formes du bandeau et des jours, sans un repas : rien d'inventé avant que l'API réponde (§ 16). */
function EmptyWeek() {
  return (
    <div aria-hidden="true" className="relative z-10 flex flex-col gap-3 px-4 pt-3">
      <div className="squelette h-16" />
      <div className="squelette h-20" />
      <div className="squelette h-20" />
      <div className="squelette h-20" />
    </div>
  )
}
