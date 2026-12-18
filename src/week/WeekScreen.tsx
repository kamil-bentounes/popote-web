import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useWeek, type Week } from '../api/ressources/week'
import { StrongPhrase } from '../budget/StrongPhrase'
import type { Phrase } from '../textes/budget'
import { week as texts } from '../textes/week'
import { Bubble } from '../ui/Bubble'
import { Enter } from '../ui/Enter'
import { Ground } from '../ui/Ground'
import { Fleche } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { useBackCloses } from '../ui/useBackCloses'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { useWideScreen } from '../ui/useWideScreen'
import { classes } from '../ui/classes'
import { CatchUpSheet } from './catch-up/CatchUpSheet'
import { dayHeadingId, offsetFrom } from './days'
import { entryId, mealEntries } from './entries'
import { DayList } from './DayList'
import { DayStrip } from './DayStrip'
import { CarriedCard } from './meal/CarriedCard'
import { MealSheet } from './meal/MealSheet'
import { MoveBar } from './meal/MoveBar'
import { useCardDrag } from './meal/useCardDrag'
import { useMealChange, type MealLanding } from './meal/useMealChange'
import { WriteLine } from './meal/WriteLine'
import { WeekMenu } from './WeekMenu'
import { bubblePhrase } from './phrases'
import { FillMealsSheet } from './placement/FillMealsSheet'
import { PlacementChoices, PlacementNotes } from './placement/PlacementActions'
import { WeekReady } from './placement/WeekReady'
import { placementPhrase } from './placement/phrases'
import { previewWeek } from './placement/plan'
import { hasChoices, usePlacement, type PlacementStep } from './placement/usePlacement'
import { usePartTaken } from './taken/usePartTaken'

/**
 * La semaine (spec du monde Semaine et Frigo, § 5) : Popote et sa bulle, le bandeau des jours, la liste des repas. Tout vient de l'état
 * que rend l'API, jusqu'au jour d'aujourd'hui et aux repas passés : l'écran ne compte rien. Avant la réponse, il pose son décor et des
 * formes vides, sans un repas. À la demande, Popote y place les parts (§ 5.1, `usePlacement`) ; toucher un repas ouvre sa feuille
 * (§ 5.2, `useMealChange`), d'où l'on peut aussi déplacer sa carte ; elle se glisse aussi au pointeur (`useCardDrag`).
 */
export function WeekScreen() {
  const { data: read, isFetching } = useWeek()
  const reducedMotion = useMouvementReduit()
  const wide = useWideScreen()
  const placement = usePlacement()
  const { step, landing, landed } = placement
  const bubbleRef = useRef<HTMLParagraphElement>(null)
  // `landOnMeal` se pose plus bas : il ne sert qu'après une réponse, quand la semaine relue est rendue.
  const mealChange = useMealChange({ step, today: read?.today, land: () => bubbleRef.current?.focus(), landOnMeal: (landing) => landOnMeal(landing) })
  // `pick` se pose plus bas : la bulle n'y amène qu'après une réponse, quand l'écran est rendu.
  const partTaken = usePartTaken({ say: mealChange.say, lookAt: (day) => pick(day) })
  const [onlyMe, setOnlyMe] = useState(false)
  const [pastOpen, setPastOpen] = useState(false)
  // Le membre dont on rattrape les repas ; il reste le temps que la feuille redescende.
  const [catchUp, setCatchUp] = useState<{ personId: string; open: boolean } | null>(null)
  // Pendant la proposition, l'écran montre la semaine telle qu'elle serait : rien n'est écrit avant « Ça me va ».
  const preview = useMemo(() => (read !== undefined && step.kind === 'proposing' ? previewWeek(read, step.proposal) : undefined), [read, step])
  const week = preview?.week ?? read
  // Ce qu'on accepte se voit en entier : « Moi seulement » se lève le temps de la proposition, et revient une fois qu'elle est tranchée.
  const filtered = onlyMe && preview === undefined
  const shown = useMemo<ReadonlySet<string>>(
    () => new Set(week === undefined ? [] : filtered ? [week.me] : week.people.map((person) => person.person_id)),
    [week, filtered],
  )

  // Venue de « Oui, place-les » au rangement : la proposition se lit sur la semaine relue, une fois, s'il reste des parts à placer. Les
  // parts neuves se comptent à part de la bulle, qui peut dire autre chose de plus pressé (une part prise, des repas à rattraper).
  const placeOnArrival = useLocation({ select: (location) => location.state.placePortions === true })
  const navigate = useNavigate()
  const { place } = placement
  useEffect(() => {
    if (!placeOnArrival || read === undefined || isFetching) return
    void navigate({ to: '.', replace: true, resetScroll: false, state: (before) => ({ ...before, placePortions: undefined }) })
    if (step.kind === 'idle' && read.fresh.count > 0) place(null)
  }, [placeOnArrival, read, isFetching, step.kind, place, navigate])

  // Venue de « Prévoir ce repas » au détail d'un jour (§ 6) : la feuille de ce repas s'ouvre, une fois, sur la semaine relue. Le focus
  // est d'abord posé sur la ligne de ce membre (ou, cachée par « Moi seulement », sur le jour) : la feuille fermée l'y rend.
  const planMeal = useLocation({ select: (location) => location.state.planMeal })
  const openPlannedMeal = useEffectEvent((wanted: NonNullable<typeof planMeal>) => {
    if (read === undefined || preview !== undefined || mealChange.moving !== null || step.kind === 'asking') return
    const meal = read.days.find((candidate) => candidate.day === wanted.day)?.meals.find((candidate) => candidate.meal === wanted.meal)
    if (meal === undefined || meal.passed) return
    const entryAmong = (seen: ReadonlySet<string>) =>
      mealEntries(meal, { today: read.today, day: wanted.day, people: read.people, shown: seen }).find((candidate) => candidate.personIds.includes(wanted.personId))
    const inView = entryAmong(shown)
    const seen = inView === undefined ? new Set(read.people.map((person) => person.person_id)) : shown
    const entry = inView ?? entryAmong(seen)
    if (entry === undefined) return
    const line = document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entryId(wanted.day, wanted.meal, entry.key))}"]`)
    ;(line ?? document.getElementById(dayHeadingId(wanted.day)))?.focus()
    mealChange.show({ day: wanted.day, meal, entry, together: seen.size > 1 })
  })
  useEffect(() => {
    if (planMeal === undefined || read === undefined || isFetching) return
    void navigate({ to: '.', replace: true, resetScroll: false, state: (before) => ({ ...before, planMeal: undefined }) })
    openPlannedMeal(planMeal)
  }, [planMeal, read, isFetching, navigate])

  useEffect(() => {
    if (landing === null) return
    if (landing.kind === 'day') document.getElementById(dayHeadingId(landing.day))?.focus()
    else bubbleRef.current?.focus()
    landed()
  }, [landing, landed])

  const { moving, stopMove } = mealChange
  // On ne déplace plus rien : le focus revient à la ligne de la carte, qui avait ouvert la feuille. Tant qu'un déplacement part, la
  // ligne n'est pas un bouton (on choisit encore) : rien ne prend le focus.
  const cancelMove = useCallback(() => {
    if (moving === null) return
    flushSync(stopMove)
    document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entryId(moving.day, moving.meal.meal, moving.entry.key))}"]`)?.focus()
  }, [moving, stopMove])
  // Le retour arrière ferme depuis un effet, où `flushSync` ne peut rien : la ligne redevient un bouton, puis prend le focus.
  useBackCloses('move', moving !== null, () => queueMicrotask(cancelMove))
  const { grab, carrying, over, carriedCardRef } = useCardDrag({ moving: moving !== null, pickUp: mealChange.pickUp, putBack: cancelMove })

  // Le repas changé : le focus va à la ligne de ceux que le changement touche ; sans elle (« Moi seulement » la cache, le repas est
  // passé depuis), à la bulle qui dit ce qu'il en est.
  const landOnMeal = ({ day, meal, personIds }: MealLanding) => {
    const changed = week?.days.find((candidate) => candidate.day === day)?.meals.find((candidate) => candidate.meal === meal)
    const entry =
      week !== undefined && changed !== undefined
        ? mealEntries(changed, { today: week.today, day, people: week.people, shown }).find((candidate) => candidate.personIds.some((id) => personIds.includes(id)))
        : undefined
    const line = entry && document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entryId(day, meal, entry.key))}"]`)
    ;(line ?? bubbleRef.current)?.focus()
  }

  const pick = (day: string) => {
    // Un jour d'avant doit être dans la liste avant qu'on l'y amène.
    if (week !== undefined && offsetFrom(week.today, day) < 0 && !pastOpen) flushSync(() => setPastOpen(true))
    const heading = document.getElementById(dayHeadingId(day))
    heading?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' })
    heading?.focus({ preventScroll: true })
  }

  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun variant="ciel" />
      <Ground className="top-66" />
      <div className="mx-auto w-full max-w-180 min-[900px]:max-w-300">
        <header className="relative z-10 flex flex-wrap items-center gap-2 px-4 pt-4">
          <Link to="/" aria-label={texts.backToHome} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11.5 bg-papier px-4 text-bouton font-extrabold shadow-dur-petit">{texts.heading}</h1>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/semaine/bilan" className="bouton bouton--blanc bouton--petit">
              {texts.review.link}
            </Link>
            <WeekMenu week={read} placement={placement} onCatchUp={(personId) => setCatchUp({ personId, open: true })} />
          </div>
        </header>
        <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat={step.kind === 'done' ? 'joie' : 'repos'} className="size-24 shrink-0" />
          <Bubble announce ref={bubbleRef} tabIndex={-1} className="min-w-0 flex-auto text-texte">
            {week === undefined ? texts.loading : <WeekBubble week={week} step={step} said={mealChange.phrase} answered={moving === null && hasChoices(step, week)} />}
          </Bubble>
        </div>
        {week === undefined ? (
          <EmptyWeek />
        ) : (
          <>
            <PlacementNotes placement={placement} />
            <div className="relative z-10 px-5">
              <WriteLine change={partTaken} />
            </div>
            {/* Sur PC, la grille montre déjà les sept jours : le bandeau, qui sert à y sauter, n'a plus lieu d'être (§ 12). */}
            {!wide && (
              <Enter rang={0}>
                <DayStrip week={week} shown={shown} onPick={pick} />
              </Enter>
            )}
            <Enter rang={1}>
              <DayList
                week={week}
                shown={shown}
                pastOpen={pastOpen}
                onTogglePast={() => setPastOpen((open) => !open)}
                onlyMe={onlyMe}
                onToggleOnlyMe={preview === undefined ? () => setOnlyMe((value) => !value) : undefined}
                proposed={preview?.proposed}
                onOpenMeal={preview === undefined ? mealChange.show : undefined}
                onGrab={grab}
                picking={moving && { from: { day: moving.day, meal: moving.meal.meal }, onPick: (day, meal) => mealChange.moveTo(week, day, meal), over }}
              />
            </Enter>
          </>
        )}
        {week !== undefined && <MealSheet week={week} change={mealChange} />}
        {read !== undefined && catchUp !== null && (
          <CatchUpSheet
            week={read}
            personId={catchUp.personId}
            open={catchUp.open}
            onClose={() => setCatchUp({ ...catchUp, open: false })}
            // Le « Oui » de la bulle a pu partir avec le dernier repas rattrapé : le focus va à la bulle, qui dit la suite.
            afterClose={() => bubbleRef.current?.focus()}
          />
        )}
        <FillMealsSheet
          open={step.kind === 'asking'}
          busy={placement.choosing}
          failed={placement.chooseFailed}
          onChoose={placement.chooseMeals}
          onClose={placement.dismiss}
          // Le focus posé sur la bulle pendant la sortie de la feuille ne tient pas (la page est inerte derrière elle) : il y revient.
          afterClose={() => bubbleRef.current?.focus()}
        />
        {/* Les choix posés au-dessus de la barre « Parle-moi », ou la barre du déplacement, ne doivent rien cacher du bas de la page. */}
        <p className={classes('relative z-10 flex justify-center px-4 pt-6', moving !== null || (week !== undefined && hasChoices(step, week)) ? 'pb-24' : 'pb-6')}>
          <Link to="/frigo" className="bouton bouton--blanc">
            {texts.seeFridge}
          </Link>
        </p>
        {moving !== null ? <MoveBar change={mealChange} onCancel={cancelMove} /> : week !== undefined && <PlacementChoices week={week} placement={placement} partTaken={partTaken} onCatchUp={() => setCatchUp({ personId: week.me, open: true })} />}
        {step.kind === 'done' && <WeekReady key={placement.celebrations} />}
        {carrying !== null && moving !== null && <CarriedCard ref={carriedCardRef} name={moving.entry.name} lifted={carrying === 'finger'} />}
      </div>
    </Screen>
  )
}

/**
 * La phrase de la bulle. Ce que dit le dernier geste sur un repas passe devant ; quand les choix posés en bas répondent à la question
 * de la bulle, elle le suit : ils ne répondent jamais à une question qui n'est plus affichée.
 */
function WeekBubble({ week, step, said, answered }: { week: Week; step: PlacementStep; said: Phrase | null; answered: boolean }) {
  const question = placementPhrase(step, week) ?? bubblePhrase(week)
  if (said === null) return <StrongPhrase phrase={question} />
  return (
    <>
      <StrongPhrase phrase={said} />
      {answered && (
        <>
          {' '}
          <StrongPhrase phrase={question} />
        </>
      )}
    </>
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
