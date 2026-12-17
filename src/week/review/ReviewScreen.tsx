import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { myGoalsOptions } from '../../api/ressources/goals'
import { reviewOptions, type Review, type ReviewedDay, type ReviewPeriod } from '../../api/ressources/review'
import { weekOptions } from '../../api/ressources/week'
import { StrongPhrase } from '../../budget/StrongPhrase'
import type { Phrase } from '../../textes/budget'
import { week as texts } from '../../textes/week'
import { NoGoals } from '../../today/Journey'
import { Bubble } from '../../ui/Bubble'
import { classes } from '../../ui/classes'
import { Flamme, Fleche } from '../../ui/icones'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { catchUpName } from '../catch-up/useCatchUp'
import { formatLongDay, formatShortWeekday, formatWeekdayNumber, parisDay } from '../days'
import { PersonToggle, Toggle } from '../Toggle'

// Une première lecture qui échoue va à la frontière de la route ; une relecture qui échoue garde ce qui est montré.
const firstReadOnly = (_error: Error, query: { state: { data: unknown } }) => query.state.data === undefined

const PERIODS = (['last_7_days', 'last_28_days'] as const).map((period) => ({ value: period, label: texts.review.periods[period] }))

/** La semaine en chiffres (§ 7) : les 7 jours ou les 4 semaines jusqu'à hier, pour moi ou l'autre membre du foyer. */
export function ReviewScreen() {
  const week = useQuery({ ...weekOptions, throwOnError: firstReadOnly }).data
  // `null` : moi, avant même que la semaine dise qui je suis.
  const [personId, setPersonId] = useState<string | null>(null)
  const [period, setPeriod] = useState<ReviewPeriod>('last_7_days')
  const name = week === undefined || personId === null ? null : catchUpName(week, personId)
  return (
    <Screen className="mx-auto flex min-h-dvh w-full max-w-180 flex-col gap-4 p-4">
      <header className="flex items-center gap-2">
        <Link to="/semaine" activeOptions={{ exact: true }} aria-label={texts.backToWeek} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
          <Fleche className="size-5 rotate-180" />
        </Link>
        <h1 className="pastille min-h-11.5 min-w-0 bg-papier px-4 text-bouton font-extrabold whitespace-normal wrap-break-word shadow-dur-petit">{name === null ? texts.review.title : texts.review.titleFor(name)}</h1>
      </header>
      {week === undefined ? (
        <p className="text-note">{texts.review.loading}</p>
      ) : (
        <>
          <PersonToggle week={week} legend={texts.review.whose} personId={personId ?? week.me} onChange={setPersonId} />
          <Toggle legend={texts.review.period} options={PERIODS} value={period} onChange={setPeriod} />
          <ReviewOf personId={personId ?? week.me} period={period} name={name} />
        </>
      )}
    </Screen>
  )
}

function ReviewOf({ personId, period, name }: { personId: string; period: ReviewPeriod; name: string | null }) {
  const read = useQuery({ ...reviewOptions(period, personId), throwOnError: firstReadOnly }).data
  if (read === undefined) return <p className="text-note">{texts.review.loading}</p>
  const phrase = phraseOf(read.phrase, name)
  return (
    <>
      {phrase !== null && (
        <div className="flex items-center gap-2">
          <Pot etat={read.phrase === 'great_week' ? 'joie' : 'repos'} className="size-20 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            <StrongPhrase phrase={phrase} />
          </Bubble>
        </div>
      )}
      {read.period === 'last_7_days' ? <Columns read={read} /> : <Dots days={read.days} name={name} />}
      <DaysTable read={read} name={name} />
      <Figures read={read} name={name} />
    </>
  )
}

/** La phrase de Popote, au nom de l'autre membre s'il en a un ; un code hors de la liste fermée (une API plus récente que ce front) n'en dit aucune. */
function phraseOf(code: string, name: string | null): Phrase | null {
  const phrases: Record<string, Phrase> = name === null ? texts.review.phrases : { ...texts.review.phrases, ...texts.review.phrasesFor(name) }
  return Object.hasOwn(phrases, code) ? phrases[code]! : null
}

/**
 * Les deux mini-jauges de chaque jour, à l'échelle de son objectif ou, sans objectif, du plus haut de la période. Sept colonnes, une
 * par jour de la semaine ; sur un écran trop étroit pour sept cibles de 44 px, elles défilent. Chacune ouvre le jour de celui dont on
 * lit le bilan.
 */
function Columns({ read }: { read: Review }) {
  const { days } = read
  const today = parisDay(read.server_now)
  const highest = {
    energy: Math.max(1, ...days.map((day) => day.energy_kcal)),
    protein: Math.max(1, ...days.map((day) => day.protein_g)),
  }
  return (
    <ol className="bloc grid grid-cols-[repeat(7,minmax(var(--cible),1fr))] gap-1 overflow-x-auto p-2">
      {days.map((day) => (
        <li key={day.day}>
          <Link
            to="/semaine/jour/$date"
            params={{ date: day.day }}
            search={{ person: read.person_id }}
            className="lien relative flex min-h-(--cible) flex-col items-center gap-1 rounded-petit px-0.5 py-1 text-note"
          >
            {/* Le nom vient du contenu, pas d'un `aria-label` qui tairait le « mer. » qu'on voit (WCAG 2.5.3). Le lien est `relative` : sans
                lui, ce texte caché s'ancrerait hors des colonnes qui défilent et élargirait la page. */}
            <span className="sr-seul">{formatLongDay(day.day, today)}</span>
            <span aria-hidden="true" className="font-extrabold">
              {formatShortWeekday(day.day)}
            </span>
            <span aria-hidden="true" className="flex h-20 items-end gap-0.75">
              <MiniGauge share={day.energy_kcal / (day.goal?.energy_kcal ?? highest.energy)} complete={day.complete} tone="bg-tomate" />
              <MiniGauge share={day.protein_g / (day.goal?.protein_g ?? highest.protein)} complete={day.complete} tone="bg-ciel" />
            </span>
            {!day.complete && (
              <span aria-hidden="true" className="font-extrabold">
                {texts.review.unknown}
              </span>
            )}
            {day.marked && (
              <span aria-hidden="true" className="text-center leading-tight">
                {texts.review.marked}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ol>
  )
}

// Au-delà de l'objectif, la jauge dépasse un peu son repère sans écraser les autres jours.
const CEILING = 1.25

function MiniGauge({ share, complete, tone }: { share: number; complete: boolean; tone: string }) {
  return (
    <span className="flex h-full w-2.5 items-end rounded-pastille border-2 border-encre bg-papier">
      <span className={classes('w-full rounded-pastille', complete ? tone : 'jour-incomplet')} style={{ height: `${(Math.min(share, CEILING) / CEILING) * 100}%` }} />
    </span>
  )
}

type Dot = keyof typeof texts.review.signs

// Un jour complet sans objectif n'est ni dans ni hors des objectifs : il a son signe, sans jugement.
const dotOf = (day: ReviewedDay): Dot => (!day.complete ? 'incomplete' : day.in_goals === null ? 'complete' : day.in_goals ? 'inGoals' : 'outOfGoals')

const DOT_TONES: Record<Dot, string> = { inGoals: 'bg-menthe', outOfGoals: 'bg-papier', complete: 'bg-papier', incomplete: 'jour-incomplet' }

/** Les 4 semaines : une ligne de sept points par semaine, chacun avec son signe, et la légende qui les dit. */
function Dots({ days, name }: { days: readonly ReviewedDay[]; name: string | null }) {
  const { signs, states } = texts.review
  const dots = days.map((day) => ({ day: day.day, dot: dotOf(day) }))
  const legend = [
    `${signs.inGoals} ${states.inGoals(name)}`,
    `${signs.outOfGoals} ${states.outOfGoals(name)}`,
    // Le signe neutre ne se dit que s'il est montré : la plupart des bilans ont un objectif chaque jour.
    ...(dots.some(({ dot }) => dot === 'complete') ? [`${signs.complete} ${states.complete}`] : []),
    `${signs.incomplete} ${states.incomplete}`,
  ]
  return (
    <div className="bloc flex flex-col gap-3 p-3">
      <ol aria-hidden="true" className="grid grid-cols-7 gap-1.5">
        {dots.map(({ day, dot }) => (
          <li key={day} className={classes('grid aspect-square place-items-center rounded-pastille border-2 border-encre font-extrabold', DOT_TONES[dot])}>
            {/* Sur les rayures, le « ? » tombait à 2,4:1 : il se pose sur le papier, seul signe non coloré d'un jour pas fini. */}
            {dot === 'incomplete' ? <span className="rounded-pastille bg-papier px-1 leading-tight">{signs[dot]}</span> : signs[dot]}
          </li>
        ))}
      </ol>
      <ul aria-label={texts.review.legend} className="flex flex-wrap gap-x-4 gap-y-1 text-note">
        {legend.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Ce que les colonnes et les points montrent, dit à un lecteur d'écran. Le bloc caché enveloppe la table : une table ne se
 * réduit pas à 1 px et, posée seule, élargirait la page à 320 px.
 */
function DaysTable({ read, name }: { read: Review; name: string | null }) {
  const { table } = texts.review
  const today = parisDay(read.server_now)
  return (
    <div className="sr-seul">
      <table>
        <caption>{table.caption(read.period)}</caption>
        <thead>
          <tr>
            <th scope="col">{table.day}</th>
            <th scope="col">{table.energy}</th>
            <th scope="col">{table.protein}</th>
            <th scope="col">{table.state}</th>
          </tr>
        </thead>
        <tbody>
          {read.days.map((day) => (
            <tr key={day.day}>
              <td>{formatLongDay(day.day, today)}</td>
              <td>{table.kcal(day.energy_kcal)}</td>
              <td>{table.grams(day.protein_g)}</td>
              <td>{stateOf(day, name)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function stateOf(day: ReviewedDay, name: string | null): string {
  const { states } = texts.review
  if (!day.complete) return day.marked ? states.marked : states.incomplete
  if (day.in_goals === null) return states.complete
  return day.in_goals ? states.inGoals(name) : states.outOfGoals(name)
}

/**
 * Aucun de mes jours de la période n'avait d'objectifs : l'invitation à les régler, ou, s'ils le sont depuis, le jour d'où ils comptent.
 * Rien tant qu'ils ne sont pas lus : l'invitation ne s'affiche pas à qui les a déjà réglés.
 */
function MyGoalsToCome() {
  const goals = useQuery(myGoalsOptions).data
  if (goals === undefined) return null
  const next = goals.current ?? goals.pending
  return next === null ? <NoGoals /> : <p>{texts.review.goalsFrom(formatWeekdayNumber(next.effective_from))}</p>
}

/** Les moyennes des jours complets, les jours dans les objectifs, la série et ce qu'on a jeté : chacun seulement s'il a de quoi se dire. */
function Figures({ read, name }: { read: Review; name: string | null }) {
  const { averages } = read
  const goal = (value: number | undefined) => (averages.variable_goal ? 'variable' : (value ?? null))
  const withoutGoals = read.days.every((day) => day.goal === null)
  return (
    <div className="flex flex-col gap-3">
      {averages.energy_kcal !== null && averages.protein_g !== null && (
        <div className="bloc flex flex-col gap-1 px-3.5 py-2.25">
          <p>{texts.review.energy(averages.energy_kcal, goal(averages.goal?.energy_kcal))}</p>
          <p>{texts.review.protein(averages.protein_g, goal(averages.goal?.protein_g))}</p>
        </div>
      )}
      {withoutGoals && (name === null ? <MyGoalsToCome /> : <p>{texts.review.noGoalsThen(name)}</p>)}
      {read.in_goals.out_of > 0 && <p>{texts.review.inGoals(read.in_goals.days, read.in_goals.out_of, name)}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {read.streak.days > 0 && (
          <p className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">
            <Flamme className="size-5 fill-tomate stroke-2" />
            <span className="sr-seul">{texts.review.streakLabel}</span>
            <span>{texts.review.streak(read.streak.days)}</span>
          </p>
        )}
        {read.discarded > 0 && <p className="text-note">{texts.review.discarded(read.discarded, read.period)}</p>}
      </div>
    </div>
  )
}
