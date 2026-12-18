import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useId, useRef, useState, type RefObject } from 'react'
import { dayOptions, type Day, type DayGauges, type DayLine } from '../../api/ressources/day'
import type { Today } from '../../api/ressources/today'
import { weekOptions, type Week } from '../../api/ressources/week'
import { StrongPhrase } from '../../budget/StrongPhrase'
import { JourneyView } from '../../today/Journey'
import { useNothingToSay } from '../../today/useNothingToSay'
import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'
import { Coche, Fleche } from '../../ui/icones'
import { Screen } from '../../ui/Screen'
import { Sheet } from '../../ui/Sheet'
import { CatchUpSheet } from '../catch-up/CatchUpSheet'
import { catchUpName, type CatchUpMeal } from '../catch-up/useCatchUp'
import { formatLongDay } from '../days'
import { EatMore } from '../eat-more/EatMore'
import { momentIn, restIn } from '../meal/phrases'
import { SaySheet } from '../meal/SaySheet'
import { WriteLine } from '../meal/WriteLine'
import { labelText, planName } from '../phrases'
import { PersonToggle } from '../Toggle'
import { EstimateSheet } from './EstimateSheet'
import { isEditable, LineSheet } from './LineSheet'
import { useDayWrites, type DayWrites, type EditableLine, type NothingEntry } from './useDayWrites'

type Meal = 'lunch' | 'dinner'
type Block = Meal | 'rest'

// Une première lecture qui échoue va à la frontière de la route ; une relecture qui échoue garde ce qui est montré.
const firstReadOnly = (_error: Error, query: { state: { data: unknown } }) => query.state.data === undefined

/**
 * Le détail d'un jour (§ 6), pour moi ou l'autre membre du foyer : ses jauges, ses trois blocs, et ce qui s'y change encore. Il s'ouvre
 * sur `person` (le bilan qu'on lisait) s'il est du foyer, sinon sur moi.
 */
export function DayScreen({ date, person }: { date: string; person: string | undefined }) {
  const week = useQuery({ ...weekOptions, throwOnError: firstReadOnly }).data
  const title = useDayTitle(week, date, person)
  const titleRef = useRef<HTMLHeadingElement>(null)
  return (
    <Screen className="mx-auto flex min-h-dvh w-full max-w-180 flex-col gap-4 p-4">
      <header className="flex items-center gap-2">
        <Link to="/semaine" activeOptions={{ exact: true }} aria-label={texts.backToWeek} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
          <Fleche className="size-5 rotate-180" />
        </Link>
        {/* Marqué, le titre s'allonge : il passe à la ligne plutôt que de sortir de l'écran. */}
        <h1 ref={titleRef} tabIndex={-1} className="pastille min-h-11.5 bg-papier px-4 py-2 text-bouton font-extrabold text-wrap shadow-dur-petit outline-none">
          {title}
        </h1>
      </header>
      {week === undefined ? <p className="text-note">{texts.day.loading}</p> : <DayOf week={week} date={date} person={person} titleRef={titleRef} />}
    </Screen>
  )
}

/** Celui dont le jour s'ouvre : celui que l'adresse nomme s'il est du foyer, sinon moi. */
const firstShown = (week: Week, person: string | undefined) => (person !== undefined && week.people.some((member) => member.person_id === person) ? person : week.me)

/**
 * Le titre du jour ; marqué « je ne note pas » (§ 16), il le dit. Il lit le jour que `DayOf` montre d'abord. La semaine est lue avant la
 * route : sans elle, le jour se dit sans son année.
 */
function useDayTitle(week: Week | undefined, date: string, person: string | undefined) {
  const shown = week === undefined ? '' : firstShown(week, person)
  const marked = useQuery({ ...dayOptions(date, shown), enabled: week !== undefined, select: (read) => read.marked }).data === true
  const title = formatLongDay(date, week?.today ?? date)
  return marked ? texts.day.markedTitle(title) : texts.day.title(title)
}

/**
 * Le même détail sur PC (§ 12), en panneau collé à droite par-dessus la grille, qui reste à sa place. `onLeave` part une fois le panneau
 * refermé (son bouton, Échap ou le fond) : c'est la route qui dit où revenir.
 */
export function DayPanel({ date, person, onLeave }: { date: string; person: string | undefined; onLeave: () => void }) {
  const week = useQuery({ ...weekOptions, throwOnError: firstReadOnly }).data
  const [open, setOpen] = useState(true)
  const title = useDayTitle(week, date, person)
  const titleRef = useRef<HTMLHeadingElement>(null)
  return (
    <Sheet side open={open} onClose={() => setOpen(false)} afterClose={onLeave} title={title} titleRef={titleRef}>
      <div className="mt-4 flex flex-col gap-4">
        {week === undefined ? <p className="text-note">{texts.day.loading}</p> : <DayOf week={week} date={date} person={person} titleRef={titleRef} />}
      </div>
      <button type="button" className="bouton bouton--blanc mt-4 w-full" onClick={() => setOpen(false)}>
        {texts.backToWeek}
      </button>
    </Sheet>
  )
}

function DayOf({ week, date, person, titleRef }: { week: Week; date: string; person: string | undefined; titleRef: RefObject<HTMLHeadingElement | null> }) {
  const [personId, setPersonId] = useState(() => firstShown(week, person))
  const options = dayOptions(date, personId)
  const read = useQuery({ ...options, throwOnError: firstReadOnly }).data
  const blockIds = useId()
  // La ligne ouverte se relit dans le jour à chaque écriture ; retirée, la feuille garde celle qu'on a touchée pour finir sa question.
  const [opened, setOpened] = useState<{ line: EditableLine; block: Block } | null>(null)
  const [lineOpen, setLineOpen] = useState(false)
  // Fermée, la feuille de l'estimation repart de sa question.
  const [estimate, setEstimate] = useState<{ line: EditableLine; block: Block; open: boolean } | null>(null)
  const [saying, setSaying] = useState<{ block: Block; open: boolean } | null>(null)
  const [catchUp, setCatchUp] = useState<{ meal: CatchUpMeal; open: boolean } | null>(null)
  // Fermée, la feuille « Manger en plus » ne garde rien : rouverte, elle relit le frigo et repart de zéro.
  const [eatMore, setEatMore] = useState<{ meal: Meal; open: boolean } | null>(null)
  const closeEstimate = () => setEstimate((current) => current && { ...current, open: false })
  const focusBlock = (block: Block) => document.getElementById(blockHeadingId(blockIds, block))?.focus()
  const writes = useDayWrites({
    dayKey: options.queryKey,
    today: week.today,
    close: () => {
      setLineOpen(false)
      closeEstimate()
    },
    // Le « rien » retiré, son « Retirer » va partir avec lui : le focus va au bloc du repas.
    nothingRemoved: focusBlock,
    // § 16 : le jour marqué ou démarqué, le focus va au titre qui le dit.
    marked: () => titleRef.current?.focus(),
  })
  const openedLine = opened === null ? null : rereadOf(read, opened.line)
  // La ligne retirée n'est plus là pour reprendre le focus : il va au bloc qui la portait.
  const focusRemovedBlock = () => {
    if (opened !== null && openedLine?.reread === undefined) focusBlock(opened.block)
  }
  // Ses vraies valeurs données, la ligne n'a plus son « estimé » pour reprendre le focus : il va au bloc qui la porte.
  const afterEstimate = () => {
    if (estimate !== null && rereadOf(read, estimate.line).reread?.estimated !== true) focusBlock(estimate.block)
    setEstimate(null)
  }

  // Le repas noté, « Noter ce repas » qui a ouvert le rattrapage n'est plus là pour reprendre le focus : il va au bloc du repas. Le
  // focus est alors resté dans la feuille qui vient de se fermer (ou sur la page) ; rendu au bouton encore là, il y reste.
  const focusNotedMeal = (meal: Meal) => {
    const focused = document.activeElement
    if (focused === null || focused === document.body || focused.closest('dialog:not([open])') !== null) {
      document.getElementById(blockHeadingId(blockIds, meal))?.focus()
    }
  }

  const name = catchUpName(week, personId)
  const actions: DayActions = {
    openLine: (touched, block) => {
      writes.forget()
      setOpened({ line: touched, block })
      setLineOpen(true)
    },
    openEstimate: (touched, block) => {
      writes.forget()
      setEstimate({ line: touched, block, open: true })
    },
    add: (block) => setSaying({ block, open: true }),
    catchUp: (meal) => setCatchUp({ meal, open: true }),
    eatMore: (meal) => setEatMore({ meal, open: true }),
    removeNothing: (meal, entry) => {
      writes.forget()
      writes.removeNothing(meal, entry)
    },
  }
  const closeEatMore = () => setEatMore((current) => current && { ...current, open: false })
  const closeSaying = () => {
    setSaying((current) => current && { ...current, open: false })
    void writes.saidElsewhere()
  }

  return (
    <>
      <PersonToggle
        week={week}
        legend={texts.day.whose}
        personId={personId}
        onChange={(person) => {
          writes.forget()
          setPersonId(person)
        }}
      />
      {read === undefined ? (
        <p className="text-note">{texts.day.loading}</p>
      ) : (
        <DayView read={read} week={week} name={name} blockIds={blockIds} writes={writes} actions={actions} lineOpen={lineOpen} />
      )}
      {openedLine !== null && <LineSheet line={openedLine.line} writes={writes} open={lineOpen} onClose={() => setLineOpen(false)} afterClose={focusRemovedBlock} />}
      {estimate !== null && (
        <EstimateSheet line={rereadOf(read, estimate.line).line} writes={writes} open={estimate.open} onClose={closeEstimate} afterClose={afterEstimate} />
      )}
      {saying !== null && read !== undefined && (
        <SaySheet
          me={week.me}
          target={{
            day: read.day,
            block: saying.block,
            portionId: saying.block === 'rest' ? null : plannedPortion(read.blocks[saying.block].meal),
            personId,
          }}
          when={saying.block === 'rest' ? restIn(week.today, read.day) : momentIn(week.today, read.day, saying.block)}
          name={name}
          open={saying.open}
          onClose={closeSaying}
          onNoted={closeSaying}
        />
      )}
      {catchUp !== null && (
        <CatchUpSheet
          week={week}
          personId={personId}
          only={catchUp.meal}
          open={catchUp.open}
          onClose={() => setCatchUp({ ...catchUp, open: false })}
          afterClose={() => focusNotedMeal(catchUp.meal.meal)}
        />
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
  openLine: (line: EditableLine, block: Block) => void
  openEstimate: (line: EditableLine, block: Block) => void
  add: (block: Block) => void
  catchUp: (meal: CatchUpMeal) => void
  eatMore: (meal: Meal) => void
  removeNothing: (meal: Meal, entry: NothingEntry) => void
}

const linesOf = (read: Day): DayLine[] => [...read.blocks.lunch.lines, ...read.blocks.dinner.lines, ...read.blocks.rest.lines]

/** La ligne touchée, relue dans le jour à chaque écriture (`reread`, absente une fois retirée) ; à sa dernière version connue (`line`). */
function rereadOf(read: Day | undefined, touched: EditableLine) {
  const reread = read === undefined ? undefined : linesOf(read).find((line) => line.line_id === touched.line_id)
  return { reread, line: reread !== undefined && reread.line_version !== null ? { ...reread, line_version: reread.line_version } : touched }
}

const blockHeadingId = (blockIds: string, block: Block) => `${blockIds}-${block}`

/** La part prévue au repas : ce qu'on dit avoir mangé la remplace (§ 5.5). */
const plannedPortion = (slot: Day['blocks'][Meal]['meal']) => (slot.plan?.kind === 'portion' ? slot.plan.portion_id : null)

/** L'état de la part prévue, que le jour ne lit pas : celui de la carte de la semaine (« encore congelée », « à sortir ce soir »). */
function plannedState(week: Week, read: Day, meal: Meal): string | null {
  const plan = read.blocks[meal].meal.plan
  if (plan?.kind !== 'portion') return null
  const card = week.days
    .find((weekDay) => weekDay.day === read.day)
    ?.meals.find((weekMeal) => weekMeal.meal === meal)
    ?.cards.find((candidate) => candidate.kind === 'portion' && candidate.dish_id === plan.dish.dish_id && candidate.person_ids.includes(read.person_id))
  return card?.label && card.label.code !== 'eaten' ? labelText(card.label, week.today) : null
}

function DayView({
  read,
  week,
  name,
  blockIds,
  writes,
  actions,
  lineOpen,
}: {
  read: Day
  week: Week
  name: string | null
  blockIds: string
  writes: DayWrites
  actions: DayActions
  lineOpen: boolean
}) {
  // Un jour se note jusqu'à 7 jours en arrière (l'API le dit) ; un jour à venir n'a que ses repas prévus.
  const writable = read.editable && !read.future
  const past = read.day < week.today
  const notCounted = [...new Set(linesOf(read).filter((line) => line.values_unknown).map((line) => line.label))]
  return (
    <>
      {read.gauges !== null && <Gauges gauges={read.gauges} name={name} today={read.day === week.today} />}
      {read.gauges !== null && notCounted.length > 0 && <p className="text-note wrap-anywhere">{texts.day.notCounted(notCounted)}</p>}
      {/* Fermée, la feuille d'une ligne laisse ici ce que Popote a dit de la dernière écriture. */}
      <div aria-live="polite">
        {!lineOpen && writes.said !== null && (
          <p>
            <StrongPhrase phrase={writes.said} />
          </p>
        )}
      </div>
      {(['lunch', 'dinner', 'rest'] as const).map((block) => (
        <BlockView
          key={block}
          block={block}
          headingId={blockHeadingId(blockIds, block)}
          read={read}
          plannedState={block === 'rest' ? null : plannedState(week, read, block)}
          name={name}
          writable={writable}
          busy={writes.busy}
          actions={actions}
        />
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

/**
 * Mes jauges sont celles de l'accueil (sans objectifs aujourd'hui, « Régler ») ; un jour d'avant mes objectifs n'en a pas : ses totaux
 * seulement. Celles de l'autre se lisent, ses objectifs se règlent chez lui.
 */
function Gauges({ gauges, name, today }: { gauges: DayGauges; name: string | null; today: boolean }) {
  const { goal } = gauges
  if (goal === null && (name !== null || !today)) {
    return (
      <div className="bloc flex flex-col gap-1 px-3.5 py-2.25">
        {name !== null && <p>{today ? texts.day.noGoals(name) : texts.day.noGoalsThatDay(name)}</p>}
        <p className="text-note">{texts.day.totals(gauges.energy_kcal, gauges.protein_g)}</p>
      </div>
    )
  }
  const journey: Today['journey'] = {
    goals_set: goal !== null,
    energy: { value: gauges.energy_kcal, goal: goal?.energy_kcal ?? null },
    protein: { value: gauges.protein_g, goal: goal?.protein_g ?? null },
  }
  return <JourneyView journey={journey} showsProteinLeft />
}

function BlockView({
  block,
  headingId,
  read,
  plannedState,
  name,
  writable,
  busy,
  actions,
}: {
  block: Block
  headingId: string
  read: Day
  plannedState: string | null
  name: string | null
  writable: boolean
  busy: boolean
  actions: DayActions
}) {
  const lines = read.blocks[block].lines
  const plan = block === 'rest' ? null : read.blocks[block].meal.plan
  const nothingEaten = block !== 'rest' && read.blocks[block].meal.state === 'nothing_eaten'
  // Pas encore noté, le repas garde ce qui est prévu au-dessus de ce qu'on a mangé en plus (§ 6.1) : il reste à noter.
  const stillPlanned = block !== 'rest' && read.blocks[block].meal.state === 'planned'
  const shownPlan = !nothingEaten && (lines.length === 0 || stillPlanned) ? plan : null
  const nothingToSay = useNothingToSay(block === 'rest' ? null : read.day)
  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2 p-3">
      {/* Focalisable par le code : il reprend le focus d'une ligne retirée. */}
      <h2 id={headingId} tabIndex={-1} className="font-extrabold outline-none">
        {texts.day.blocks[block]}
      </h2>
      {nothingEaten && <NothingEaten meal={block} entry={writable ? read.blocks[block].nothing_entry : null} busy={busy} actions={actions} />}
      {shownPlan !== null && <p className="wrap-anywhere hyphens-auto">{texts.day.planned(planName(shownPlan), plannedState)}</p>}
      {lines.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {lines.map((line) => (
            <LineRow key={line.line_id} line={line} block={block} writable={writable} actions={actions} />
          ))}
        </ul>
      )}
      {lines.length === 0 && !nothingEaten && plan === null && <p className="text-note">{read.future ? texts.day.nothingPlanned : texts.day.nothing}</p>}
      <div className="flex flex-wrap gap-2">
        {block !== 'rest' && <MealAction meal={block} read={read} name={name} writable={writable} actions={actions} />}
        {/* § 6.1 : des parts en plus, sur un repas de moi prévu, noté ou vide ; celui où je n'étais pas là se dit d'abord. */}
        {block !== 'rest' && writable && name === null && read.blocks[block].meal.state !== 'away' && (
          <Button variant="blanc" size="petit" onClick={() => actions.eatMore(block)}>
            {texts.eatMore.open}
          </Button>
        )}
        {writable && !nothingToSay && (
          <Button variant="blanc" size="petit" onClick={() => actions.add(block)}>
            {name === null ? texts.day.add : texts.day.addFor(name)}
          </Button>
        )}
      </div>
    </section>
  )
}

/** « Rien mangé » est une note (§ 4.4) : dite avec sa coche, comme la grille, elle se retire tant qu'elle est la dernière saisie du repas. */
function NothingEaten({ meal, entry, busy, actions }: { meal: Meal; entry: NothingEntry | null; busy: boolean; actions: DayActions }) {
  return (
    <div className="flex items-center gap-2">
      <p className="flex min-h-11 flex-auto items-center gap-1 font-semibold">
        {texts.slot.nothing_eaten}
        <Coche className="size-4 shrink-0" />
      </p>
      {entry !== null && (
        <Button variant="blanc" size="petit" busy={busy} onClick={() => actions.removeNothing(meal, entry)}>
          {texts.day.line.remove}
        </Button>
      )}
    </div>
  )
}

/** Ce que le repas demande : le noter s'il est passé sans l'être, le prévoir s'il est à venir et vide. */
function MealAction({ meal, read, name, writable, actions }: { meal: Meal; read: Day; name: string | null; writable: boolean; actions: DayActions }) {
  const slot = read.blocks[meal].meal
  if (read.future) {
    return slot.state === 'nothing_planned' ? (
      <Link to="/semaine" state={{ planMeal: { day: read.day, meal, personId: read.person_id } }} className="bouton bouton--jaune bouton--petit">
        {texts.day.planMeal}
      </Link>
    ) : null
  }
  // « Je ne sais plus » laisse le repas pas noté (§ 5.3) : seule la bulle ne le ramène plus, il se note encore d'ici.
  if (!writable || !(slot.needs_noting || (slot.skipped && !read.marked))) return null
  return (
    <Button variant="jaune" size="petit" onClick={() => actions.catchUp({ day: read.day, meal })}>
      {slot.state === 'away' ? texts.day.sayAway(name) : texts.day.noteMeal}
    </Button>
  )
}

function LineRow({ line, block, writable, actions }: { line: DayLine; block: Block; writable: boolean; actions: DayActions }) {
  const content = (
    <>
      {/* Un libellé qui finit par un chiffre (« Salade composée 1 ») ne se lit pas avec ses valeurs : elles vont à la ligne, et la lecture vocale marque la pause. */}
      <span className="block font-semibold">
        {line.label}
        <span className="sr-seul">, </span>
      </span>
      <span className="block">
        {/* Le libellé d'un aliment dit déjà sa quantité (« skyr × 2 pots ») : la redire la doublerait. */}
        {line.kind !== 'food' && line.quantity !== null && <>{texts.day.quantity(line.quantity.amount, line.quantity.unit)} </>}
        <span className="text-note">{line.values_unknown ? texts.day.valuesUnknown : texts.day.values(line.kcal, line.protein_g)}</span>
      </span>
    </>
  )
  return (
    <li className="flex items-center gap-2">
      {isEditable(line, writable) ? (
        <button type="button" className="min-h-11 min-w-0 flex-auto text-left wrap-anywhere" onClick={() => actions.openLine(line, block)}>
          {content}
        </button>
      ) : (
        <p className="min-w-0 flex-auto wrap-anywhere">{content}</p>
      )}
      {line.estimated && (
        <>
          {' '}
          {isEditable(line, writable) ? (
            <button type="button" className="lien min-h-11 shrink-0 text-note" onClick={() => actions.openEstimate(line, block)}>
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
