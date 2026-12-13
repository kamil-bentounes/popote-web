import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { dayOptions, type Day, type DayGauges, type DayLine } from '../../api/ressources/day'
import type { Today } from '../../api/ressources/today'
import { weekOptions, type Week } from '../../api/ressources/week'
import { StrongPhrase } from '../../budget/StrongPhrase'
import { JourneyView } from '../../today/Journey'
import { SoonSheet } from '../../today/SoonSheet'
import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'
import { Fleche } from '../../ui/icones'
import { Screen } from '../../ui/Screen'
import { Sheet } from '../../ui/Sheet'
import { CatchUpSheet } from '../catch-up/CatchUpSheet'
import { catchUpName, type CatchUpMeal } from '../catch-up/useCatchUp'
import { formatLongDay } from '../days'
import { EatMore } from '../eat-more/EatMore'
import { momentIn } from '../meal/phrases'
import { WriteLine } from '../meal/WriteLine'
import { isEditable, LineSheet } from './LineSheet'
import { useDayWrites, type DayWrites, type EditableLine } from './useDayWrites'

type Meal = 'lunch' | 'dinner'
type Block = Meal | 'rest'

// Une première lecture qui échoue va à la frontière de la route ; une relecture qui échoue garde ce qui est montré.
const firstReadOnly = (_error: Error, query: { state: { data: unknown } }) => query.state.data === undefined

/** Le détail d'un jour (§ 6), pour moi ou l'autre membre du foyer : ses jauges, ses trois blocs, et ce qui s'y change encore. */
export function DayScreen({ date }: { date: string }) {
  const week = useQuery({ ...weekOptions, throwOnError: firstReadOnly }).data
  return (
    <Screen className="mx-auto flex min-h-dvh w-full max-w-180 flex-col gap-4 p-4">
      <header className="flex items-center gap-2">
        <Link to="/semaine" activeOptions={{ exact: true }} aria-label={texts.day.back} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
          <Fleche className="size-5 rotate-180" />
        </Link>
        <h1 className="pastille h-11.5 bg-papier px-4 text-bouton font-extrabold shadow-dur-petit">{texts.day.title(formatLongDay(date))}</h1>
      </header>
      {week === undefined ? <p className="text-note">{texts.day.loading}</p> : <DayOf week={week} date={date} />}
    </Screen>
  )
}

/**
 * Le même détail sur PC (§ 12), en panneau collé à droite par-dessus la grille, qui reste à sa place. `onLeave` part une fois le panneau
 * refermé (son bouton, Échap ou le fond) : c'est la route qui dit où revenir.
 */
export function DayPanel({ date, onLeave }: { date: string; onLeave: () => void }) {
  const week = useQuery({ ...weekOptions, throwOnError: firstReadOnly }).data
  const [open, setOpen] = useState(true)
  return (
    <Sheet side open={open} onClose={() => setOpen(false)} afterClose={onLeave} title={texts.day.title(formatLongDay(date))}>
      <div className="mt-4 flex flex-col gap-4">{week === undefined ? <p className="text-note">{texts.day.loading}</p> : <DayOf week={week} date={date} />}</div>
      <button type="button" className="bouton bouton--blanc mt-4 w-full" onClick={() => setOpen(false)}>
        {texts.day.back}
      </button>
    </Sheet>
  )
}

function DayOf({ week, date }: { week: Week; date: string }) {
  const [personId, setPersonId] = useState(week.me)
  const options = dayOptions(date, personId)
  const read = useQuery({ ...options, throwOnError: firstReadOnly }).data
  // La ligne ouverte se relit dans le jour à chaque écriture ; retirée, la feuille garde celle qu'on a touchée pour finir sa question.
  const [opened, setOpened] = useState<EditableLine | null>(null)
  const [lineOpen, setLineOpen] = useState(false)
  const [estimateOpen, setEstimateOpen] = useState(false)
  const [soonOpen, setSoonOpen] = useState(false)
  const [catchUp, setCatchUp] = useState<{ meal: CatchUpMeal; open: boolean } | null>(null)
  // Fermée, la feuille « Manger en plus » ne garde rien : rouverte, elle relit le frigo et repart de zéro.
  const [eatMore, setEatMore] = useState<{ meal: Meal; open: boolean } | null>(null)
  const writes = useDayWrites({ dayKey: options.queryKey, close: () => setLineOpen(false) })
  const reread = read === undefined || opened === null ? undefined : linesOf(read).find((line) => line.line_id === opened.line_id)
  const line = reread !== undefined && reread.line_version !== null ? { ...reread, line_version: reread.line_version } : opened

  const name = catchUpName(week, personId)
  const others = week.people.filter((person) => person.person_id !== week.me)
  const actions: DayActions = {
    openLine: (touched) => {
      writes.forget()
      setOpened(touched)
      setLineOpen(true)
    },
    openEstimate: () => setEstimateOpen(true),
    soon: () => setSoonOpen(true),
    catchUp: (meal) => setCatchUp({ meal, open: true }),
    eatMore: (meal) => setEatMore({ meal, open: true }),
  }
  const closeEatMore = () => setEatMore((current) => current && { ...current, open: false })

  return (
    <>
      {others.length > 0 && (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">{texts.day.whose}</legend>
          {[{ person_id: week.me, first_name: texts.day.me }, ...others].map((person) => (
            <Button
              key={person.person_id}
              size="petit"
              variant={person.person_id === personId ? 'jaune' : 'blanc'}
              aria-pressed={person.person_id === personId}
              onClick={() => setPersonId(person.person_id)}
            >
              {person.first_name}
            </Button>
          ))}
        </fieldset>
      )}
      {read === undefined ? (
        <p className="text-note">{texts.day.loading}</p>
      ) : (
        <DayView read={read} week={week} name={name} writes={writes} actions={actions} lineOpen={lineOpen} />
      )}
      {line !== null && <LineSheet line={line} writes={writes} open={lineOpen} onClose={() => setLineOpen(false)} />}
      <Sheet open={estimateOpen} onClose={() => setEstimateOpen(false)} title={texts.day.estimate.title}>
        <p className="mt-3">{texts.day.estimate.question}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="blanc" onClick={() => setEstimateOpen(false)}>
            {texts.day.estimate.fine}
          </Button>
          <Button
            variant="jaune"
            onClick={() => {
              setEstimateOpen(false)
              setSoonOpen(true)
            }}
          >
            {texts.day.estimate.give}
          </Button>
        </div>
      </Sheet>
      <SoonSheet open={soonOpen} onClose={() => setSoonOpen(false)} />
      {catchUp !== null && (
        <CatchUpSheet week={week} personId={personId} only={catchUp.meal} open={catchUp.open} onClose={() => setCatchUp({ ...catchUp, open: false })} />
      )}
      {eatMore !== null && read !== undefined && (
        <Sheet open={eatMore.open} onClose={closeEatMore} afterClose={() => setEatMore(null)} title={texts.capitalized(momentIn(week.today, read.day, eatMore.meal))}>
          <EatMore
            target={{ today: week.today, me: week.me, people: week.people, day: read.day, meal: eatMore.meal }}
            onBack={closeEatMore}
            onDone={(phrase) => {
              writes.tell(phrase)
              closeEatMore()
            }}
          />
        </Sheet>
      )}
    </>
  )
}

interface DayActions {
  openLine: (line: EditableLine) => void
  openEstimate: () => void
  soon: () => void
  catchUp: (meal: CatchUpMeal) => void
  eatMore: (meal: Meal) => void
}

const linesOf = (read: Day): DayLine[] => [...read.blocks.lunch.lines, ...read.blocks.dinner.lines, ...read.blocks.rest.lines]

function DayView({ read, week, name, writes, actions, lineOpen }: { read: Day; week: Week; name: string | null; writes: DayWrites; actions: DayActions; lineOpen: boolean }) {
  // Un jour se note jusqu'à 7 jours en arrière (l'API le dit) ; un jour à venir n'a que ses repas prévus.
  const writable = read.editable && !read.future
  const past = read.day < week.today
  return (
    <>
      {read.gauges !== null && <Gauges gauges={read.gauges} name={name} />}
      {/* Fermée, la feuille d'une ligne laisse ici ce que Popote a dit de la dernière écriture. */}
      <div aria-live="polite">
        {!lineOpen && writes.said !== null && (
          <p>
            <StrongPhrase phrase={writes.said} />
          </p>
        )}
      </div>
      {(['lunch', 'dinner', 'rest'] as const).map((block) => (
        <BlockView key={block} block={block} read={read} name={name} writable={writable} actions={actions} />
      ))}
      {name === null && writable && past && (read.marked || !read.complete) && (
        <div className="flex flex-wrap items-center gap-2">
          {read.marked ? (
            <Button variant="blanc" busy={writes.busy} onClick={() => writes.unskipDay(read.day)}>
              {texts.catchUp.unskipDay}
            </Button>
          ) : (
            <Button variant="blanc" busy={writes.busy} onClick={() => writes.skipDay(read.day)}>
              {texts.catchUp.skipDay}
            </Button>
          )}
        </div>
      )}
      {!lineOpen && <WriteLine change={writes} />}
    </>
  )
}

/** Mes jauges sont celles de l'accueil (sans objectifs, « Régler ») ; celles de l'autre se lisent, ses objectifs se règlent chez lui. */
function Gauges({ gauges, name }: { gauges: DayGauges; name: string | null }) {
  const { goal } = gauges
  if (name !== null && goal === null) {
    return (
      <div className="bloc flex flex-col gap-1 px-3.5 py-2.25">
        <p>{texts.day.noGoals(name)}</p>
        <p className="text-note">{texts.day.totals(gauges.energy_kcal, gauges.protein_g)}</p>
      </div>
    )
  }
  const journey: Today['journey'] = {
    goals_set: goal !== null,
    energy: { value: gauges.energy_kcal, goal: goal?.energy_kcal ?? null },
    protein: { value: gauges.protein_g, goal: goal?.protein_g ?? null },
  }
  return <JourneyView journey={journey} />
}

function BlockView({ block, read, name, writable, actions }: { block: Block; read: Day; name: string | null; writable: boolean; actions: DayActions }) {
  const headingId = useId()
  const lines = read.blocks[block].lines
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2 p-3">
      <h2 id={headingId} className="font-extrabold">
        {texts.day.blocks[block]}
      </h2>
      {lines.length === 0 ? (
        <p className="text-note">{texts.day.nothing}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {lines.map((line) => (
            <LineRow key={line.line_id} line={line} writable={writable} actions={actions} />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {block !== 'rest' && <MealAction meal={block} read={read} name={name} writable={writable} actions={actions} />}
        {/* § 6.1 : des parts en plus, sur un repas de moi prévu, noté ou vide ; celui où je n'étais pas là se dit d'abord. */}
        {block !== 'rest' && writable && name === null && read.blocks[block].meal.state !== 'away' && (
          <Button variant="blanc" size="petit" onClick={() => actions.eatMore(block)}>
            {texts.eatMore.open}
          </Button>
        )}
        {writable && (
          <Button variant="blanc" size="petit" onClick={actions.soon}>
            {name === null ? texts.day.add : texts.day.addFor(name)}
          </Button>
        )}
      </div>
    </section>
  )
}

/** Ce que le repas demande : le noter s'il est passé sans l'être, le prévoir s'il est à venir et vide. */
function MealAction({ meal, read, name, writable, actions }: { meal: Meal; read: Day; name: string | null; writable: boolean; actions: DayActions }) {
  const slot = read.blocks[meal].meal
  if (read.future) {
    return slot.state === 'nothing_planned' ? (
      <Link to="/semaine" className="bouton bouton--jaune bouton--petit">
        {texts.day.planMeal}
      </Link>
    ) : null
  }
  if (!writable || !slot.needs_noting) return null
  return (
    <Button variant="jaune" size="petit" onClick={() => actions.catchUp({ day: read.day, meal })}>
      {slot.state === 'away' ? texts.day.sayAway(name) : texts.day.noteMeal}
    </Button>
  )
}

function LineRow({ line, writable, actions }: { line: DayLine; writable: boolean; actions: DayActions }) {
  const content = (
    <>
      <span className="font-semibold">{line.label}</span>
      {line.quantity !== null && <> {texts.day.quantity(line.quantity.amount, line.quantity.unit)}</>}{' '}
      <span className="text-note">{texts.day.values(line.kcal, line.protein_g)}</span>
    </>
  )
  return (
    <li className="flex items-center gap-2">
      {isEditable(line, writable) ? (
        <button type="button" className="min-h-11 min-w-0 flex-auto text-left" onClick={() => actions.openLine(line)}>
          {content}
        </button>
      ) : (
        <p className="min-w-0 flex-auto">{content}</p>
      )}
      {line.estimated && (
        <>
          {' '}
          {writable ? (
            <button type="button" className="lien min-h-11 shrink-0 text-note" onClick={actions.openEstimate}>
              {texts.day.estimated}
            </button>
          ) : (
            <span className="shrink-0 text-note">{texts.day.estimated}</span>
          )}
        </>
      )}
    </li>
  )
}
