import { useLayoutEffect, useRef } from 'react'
import type { Week } from '../api/ressources/week'
import { week as texts } from '../textes/week'
import { classes } from '../ui/classes'
import { dayNumber, formatWeekdayNumber, weekdayInitial } from './days'
import { mealDot } from './entries'

/**
 * Le bandeau des jours (§ 5) : quatorze pastilles qui défilent, sept à la fois (un peu moins sur un écran trop étroit pour sept
 * cibles de 44 px). Il s'ouvre sur aujourd'hui ; les sept jours d'avant sont à sa gauche. Sous chaque jour, deux points, midi et
 * soir : plein quand le repas est prévu ou noté, creux sinon. Le nom de la pastille dit ce que montrent les points (§ 16) : la
 * couleur n'est jamais le seul signe.
 */
export function DayStrip({ week, shown, onPick }: { week: Week; shown: ReadonlySet<string>; onPick: (day: string) => void }) {
  const list = useRef<HTMLUListElement>(null)
  const todayIndex = week.days.findIndex((day) => day.day === week.today)
  useLayoutEffect(() => {
    const today = list.current?.children[todayIndex]
    if (list.current && today instanceof HTMLElement) list.current.scrollLeft = today.offsetLeft
  }, [todayIndex])
  return (
    <nav aria-label={texts.strip} className="relative z-10 px-4 pt-3">
      <ul ref={list} className="relative flex snap-x snap-mandatory gap-1.5 overflow-x-auto pb-1.5 [scrollbar-width:none]">
        {week.days.map(({ day, meals }) => {
          const today = day === week.today
          const dots = meals.map((meal) => ({ meal: meal.meal, ...mealDot(meal, shown) }))
          return (
            <li key={day} className="min-w-(--cible) shrink-0 basis-[calc((100%-2.25rem)/7)] snap-start">
              <button
                type="button"
                aria-current={today ? 'date' : undefined}
                onClick={() => onPick(day)}
                className={classes(
                  'flex min-h-16 w-full flex-col items-center justify-center gap-0.5 rounded-petit border-[length:var(--trait)] border-encre font-extrabold text-encre shadow-dur-petit focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre focus-visible:shadow-[var(--shadow-dur-petit),0_0_0_11px_var(--color-jaune)]',
                  today ? 'bg-jaune' : 'bg-papier',
                )}
              >
                <span className="sr-seul">{[formatWeekdayNumber(day), ...dots.map(({ meal, state }) => texts.dot(meal, state))].join(', ')}</span>
                <span aria-hidden="true" className="text-texte leading-none">
                  {weekdayInitial(day)}
                </span>
                <span aria-hidden="true" className="text-pastille leading-none">
                  {dayNumber(day)}
                </span>
                <span aria-hidden="true" className="flex gap-1 pt-0.5">
                  {dots.map(({ meal, filled }) => (
                    <span key={meal} className={classes('size-2 rounded-full border-2 border-encre', filled ? 'bg-encre' : 'bg-papier')} />
                  ))}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
