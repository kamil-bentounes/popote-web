import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import type { MembreDuFoyer } from '../api/ressources/foyer'
import { useToday, type MealEntryCancelled, type Today } from '../api/ressources/today'
import { formatDayHeader } from '../budget/calendar'
import { StrongPhrase } from '../budget/StrongPhrase'
import { BubbleCatchUp, type CatchUpTarget } from '../fridge/BubbleActions'
import { gesturePhrase } from '../fridge/phrases'
import { useBubbleGesture } from '../fridge/useBubbleGesture'
import { useReader } from '../fridge/useReader'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'
import type { Who } from '../textes/week'
import { Avatar } from '../ui/Avatar'
import { memberTone } from '../ui/memberTone'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Ground } from '../ui/Ground'
import { Flamme } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { offsetFrom } from '../week/days'
import { momentIn } from '../week/meal/phrases'
import { ChoreAction } from './ChoreBubble'
import { choreMood, choreSaid } from './chores'
import { dessertNotedPhrase, offerPhrase } from './dessert'
import { DessertSheet } from './DessertSheet'
import { greetingPhrase } from './greeting'
import { JourneyView } from './Journey'
import { MealRowView } from './MealRow'
import { otherNotedPhrase } from './other'
import { OtherSheet } from './OtherSheet'
import { useChore } from './useChore'
import { useChoreFocus } from './useChoreFocus'
import { useEaten, type Eaten, type EatenStep } from './useEaten'
import { useNothingToSay } from './useNothingToSay'
import { usePopoteResting } from './usePopoteView'
import { WorldsView } from './Worlds'

// Le soleil n'a que deux teintes : la couleur 1 garde le jaune, la 2 prend le rose (captures 08 et 34), les suivantes alternent. L'avatar,
// lui, prend la couleur choisie dans « Notre foyer ».
const isSecondColor = (state: Today | undefined) => state !== undefined && state.person.color_slot % 2 === 0

/** § 5.1 : la bulle d'un repas noté, selon la journée après lui. Un objectif est atteint à sa valeur. */
function notedPhrase(state: Today): Phrase {
  const { energy, protein, goals_set } = state.journey
  if (!goals_set || energy.goal === null || protein.goal === null) {
    const single = state.worlds.fridge.single_dish
    const sameDish = single !== null && single.short_name === state.meal_row.dish?.short_name
    return texts.eaten.enjoy(sameDish ? { portions: single.portions, dish: single.short_name } : undefined)
  }
  // Au gramme près, arrondi vers le haut : il ne manque jamais « 0 g ».
  if (protein.value < protein.goal) return texts.eaten.proteinLeft(Math.ceil(protein.goal - protein.value))
  if (energy.value > energy.goal) return texts.eaten.energyOver(energy.value - energy.goal)
  return texts.eaten.proteinReached
}

const MEALS: readonly Today['meal'][] = ['lunch', 'dinner']

/** À qui étaient ces repas, d'après le foyer : nul si aucun de ces membres n'y est connu. */
function whose(personIds: ReadonlySet<string>, members: readonly MembreDuFoyer[]): Who | null {
  const known = members.filter(({ id }) => personIds.has(id))
  const other = known.find(({ is_me }) => !is_me)
  if (other === undefined) return known.length === 0 ? null : { kind: 'me' }
  if (known.length > 1) return { kind: 'both' }
  return other.first_name === null ? null : { kind: 'other', firstName: other.first_name }
}

/**
 * « C’est annulé. », et les repas que les parts rendues ne retrouvent pas, selon pourquoi (§ 10 de la spec Semaine) : ceux pris
 * entre-temps, avec à qui ils étaient, du plus proche au plus loin ; ceux qu'une part sortie n'atteint plus. Chacun une fois.
 */
function cancelledPhrase(state: Today, lostMeals: MealEntryCancelled['lost_meals'], members: readonly MembreDuFoyer[]): Phrase {
  const taken = lostMeals.filter(({ reason }) => reason === 'taken')
  const expired = lostMeals.filter(({ reason }) => reason === 'expires_before')
  const changed = new Map<string, { day: string; meal: Today['meal']; personIds: Set<string> }>()
  const inOrder = taken.toSorted((one, other) => one.day.localeCompare(other.day) || MEALS.indexOf(one.meal) - MEALS.indexOf(other.meal))
  for (const { day, meal, person_id } of inOrder) {
    const group = changed.get(`${day} ${meal}`) ?? { day, meal, personIds: new Set<string>() }
    group.personIds.add(person_id)
    changed.set(`${day} ${meal}`, group)
  }
  const meals = [...changed.values()].map(({ day, meal, personIds }) => ({
    moment: momentIn(state.day, day, meal),
    offset: offsetFrom(state.day, day),
    who: whose(personIds, members),
  }))
  const moments = new Set(expired.map(({ day, meal }) => momentIn(state.day, day, meal)))
  return texts.eaten.cancelled({ parts: taken.length, meals }, { parts: expired.length, moments: [...moments] })
}

const isLastPortionTaken = (step: EatenStep | null): step is { name: 'conflict'; code: string; taker: string } =>
  step?.name === 'conflict' && step.code === 'part_plus_disponible' && step.taker !== null

function bubblePhrase(state: Today, { step, dessert, other }: Pick<Eaten, 'step' | 'dessert' | 'other'>): Phrase {
  if (isLastPortionTaken(step)) return texts.eaten.lastPortionTaken(step.taker)
  switch (step?.name) {
    case 'pending':
      return texts.eaten.pending
    case 'uncertain':
      return texts.eaten.unsure
    case 'unverified':
      return texts.eaten.unreachable
    case 'refused':
      return texts.eaten.refused
    case 'noted':
      if (other) return otherNotedPhrase(state.journey)
      return dessert ? dessertNotedPhrase(state) : notedPhrase(state)
    case 'cancelled':
      return cancelledPhrase(state, step.lostMeals, step.members)
    case 'not-cancelled':
      return texts.eaten.notCancelled
    // Le plat a changé, le repas est déjà noté, ou la dernière part est partie sans qu'on sache à qui : l'écran est à jour.
    case 'conflict':
      return texts.eaten.mealChanged
    default:
      return greetingPhrase(state)
  }
}

function potMood(step: EatenStep | null): EtatMarmite {
  if (step?.name === 'noted') return 'joie'
  if (isLastPortionTaken(step)) return 'inquiet'
  return step !== null && ['checking', 'uncertain', 'unverified', 'refused', 'not-cancelled'].includes(step.name) ? 'inquiet' : 'repos'
}

const ARRIVAL_MS = 1500
const REACTION_MS = 2300

/** Vrai une fois `ms` passées depuis que `key` a sa valeur ; tout de suite pour 0. */
function useElapsed(key: unknown, ms: number): boolean {
  const [elapsed, setElapsed] = useState<{ key: unknown } | null>(null)
  useEffect(() => {
    if (ms === 0) return
    const timer = setTimeout(() => setElapsed({ key }), ms)
    return () => clearTimeout(timer)
  }, [key, ms])
  return ms === 0 || elapsed?.key === key
}

/**
 * L'accueil (spec, § 4) : la série, Popote et sa salutation, le repas du moment, la journée et les quatre tuiles. Le jour, le repas
 * et le moment de la salutation viennent de P1 : l'écran ne lit jamais l'horloge de l'appareil. Avant la réponse, l'en-tête et la
 * marmite sont là, le reste a sa forme vide (§ 8).
 */
export function HomeScreen() {
  const { data: state } = useToday()
  const second = isSecondColor(state)
  const eaten = useEaten(state)
  const chores = useChore()
  const reader = useReader(state?.chore, chores.chore)
  const resting = usePopoteResting()
  const nothingToSay = useNothingToSay(null)
  const column = useRef<HTMLDivElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const cancelLink = useRef<HTMLButtonElement>(null)
  const bubbleBox = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLOutputElement>(null)
  const bubbleAction = useRef<HTMLButtonElement>(null)
  // Les questions (« Tu l'as mangée ? », « Et ta part ? ») se répondent comme dans la bulle du Frigo (§ 8) : la bulle dit la suite.
  const gesture = useBubbleGesture(() => bubble.current?.focus())
  const [catchUp, setCatchUp] = useState<{ target: CatchUpTarget; open: boolean } | null>(null)
  const [otherOpen, setOtherOpen] = useState(false)
  const otherNoted = useRef(false)
  const [dessertOpen, setDessertOpen] = useState(false)
  // L'instant de l'appui sur « + Dessert » : la bulle dit ce qui reste, jusqu'à ce que la ligne ou la chose à faire reprenne la parole ;
  // la feuille refermée sans dessert la rend à qui l'avait, une question pas encore réglée avec ses boutons.
  const [offeredSince, setOfferedSince] = useState<number | null>(null)
  // § 12 : après « Annuler », le focus va au bouton de la ligne, ou à la bulle quand la ligne n'en a plus ; un échec le rend au
  // lien, que « Je vérifie… » a pu retirer le temps de relire P1. Noté sans « + Dessert » à offrir, « Mangé » s'en va avec le focus
  // qu'il tenait : la bulle, qui dit que c'est noté, le reprend.
  useEffect(() => {
    if (eaten.step?.name === 'cancelled') (action.current ?? bubble.current)?.focus()
    if (eaten.step?.name === 'noted' && action.current === null && document.activeElement === document.body) bubble.current?.focus()
    if (eaten.step?.name === 'not-cancelled') cancelLink.current?.focus()
  }, [eaten.step])
  useChoreFocus(chores.step, bubbleBox, bubble, bubbleAction)

  // § 4.2 : la chose à faire (ou l'invitation) remplace la salutation après 1,5 s ; la réaction à « Mangé » lui rend la parole après
  // 2,3 s. La bulle donne la parole à la ligne du repas, à la chose à faire ou à l'offre d'un dessert, selon ce qu'on a touché en
  // dernier.
  const arrived = useElapsed(state !== undefined, useMouvementReduit() ? 0 : ARRIVAL_MS)
  const reaction = eaten.step?.name === 'noted' || eaten.step?.name === 'cancelled' ? eaten.step : null
  const reacted = useElapsed(reaction, REACTION_MS)
  const choreSince = Math.max(chores.since ?? -Infinity, gesture.since ?? -Infinity)
  const latest = Math.max(eaten.since ?? -Infinity, choreSince, offeredSince ?? -Infinity)
  const offerSpeaks = offeredSince !== null && offeredSince === latest
  const choreLast = choreSince > -Infinity && choreSince === latest
  // « C'est annulé. » confirme, puis rend la parole pour de bon : la chose à faire réglée ailleurs ne le ferait pas revenir. Le mot d'un
  // repas noté ne la cède qu'à une chose à faire. Une annulation qui dit où sont passées les parts (un repas qu'elles ne retrouvent pas)
  // est une nouvelle, trop longue pour 2,3 s et dite nulle part ailleurs : elle garde la parole jusqu'au geste suivant (WCAG 2.2.1).
  const news = reaction?.name === 'cancelled' && reaction.lostMeals.length > 0
  const reactionOver = reaction !== null && reacted && !news && (reaction.name === 'cancelled' || state?.chore != null)
  const eatenSpeaks = eaten.step !== null && !choreLast && !offerSpeaks && !reactionOver
  const said =
    state &&
    (offerSpeaks
      ? offerPhrase(state.journey)
      : eatenSpeaks
        ? bubblePhrase(state, eaten)
        : (gesturePhrase(gesture, state.day) ?? choreSaid(state, chores, arrived, resting, reader) ?? greetingPhrase(state)))

  const [confetti, setConfetti] = useState({ count: 0, origin: { x: 0, y: 0 } })
  const celebrate = (picture: HTMLElement) => {
    const from = picture.getBoundingClientRect()
    const within = column.current?.getBoundingClientRect() ?? from
    setConfetti(({ count }) => ({ count: count + 1, origin: { x: from.left - within.left + from.width / 2, y: from.top - within.top + from.height / 2 } }))
  }
  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun variant={second ? 'rose' : undefined} />
      <Ground className="top-58" />
      {/* À la largeur de la barre sur un téléphone ; sur PC, plus large, à gauche de la colonne de Popote (spec § 9). */}
      <div ref={column} className="relative z-10 mx-auto max-w-140 min-[900px]:max-w-185">
        <header className="flex items-center gap-2 px-4 pt-4">
          <h1 className="sr-seul">{texts.heading}</h1>
          {/* Le nom de l'appli, que le titre du document dit déjà : rien à relire. */}
          <span aria-hidden="true" className="titre mr-auto hidden text-titre-m min-[900px]:block">
            {texts.brand}
          </span>
          <Streak state={state} />
          <Link to="/reglages" aria-label={texts.settings} className="ml-auto shrink-0 rounded-petit min-[900px]:ml-0 focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre focus-visible:shadow-[0_0_0_11px_var(--color-jaune)]">
            {state === undefined ? (
              <span aria-hidden="true" className="squelette block size-11.5 rounded-petit" />
            ) : (
              <Avatar
                name={state.person.first_name}
                letter={state.person.first_name.charAt(0).toLocaleUpperCase('fr')}
                tone={memberTone(state.person.color_slot)}
                className="size-11.5 rounded-petit text-bouton"
              />
            )}
          </Link>
        </header>
        <div className="flex min-h-43 items-center gap-2 pr-4 pl-3">
          <Pot data-home-pot etat={eatenSpeaks ? potMood(eaten.step) : choreMood(chores.step)} className="size-35 shrink-0" />
          <div className="flex min-w-0 flex-auto flex-col items-start gap-2">
            {/* Le texte est dans une région `status` montée avant lui, pour que chaque changement s'annonce ; le bouton est sous lui. */}
            <div ref={bubbleBox} className="bulle w-full text-texte">
              <output ref={bubble} tabIndex={-1} className="block">
                {said ? <StrongPhrase phrase={said} /> : <span aria-hidden="true" className="squelette block h-5 w-40" />}
              </output>
              {state && !eatenSpeaks && !offerSpeaks && (
                <ChoreAction
                  ref={bubbleAction}
                  state={state}
                  chores={chores}
                  gesture={gesture}
                  onCatchUp={(target) => setCatchUp({ target, open: true })}
                  arrived={arrived}
                />
              )}
            </div>
            {eatenSpeaks && isLastPortionTaken(eaten.step) && (
              <div className="flex gap-2">
                <Button variant="jaune" size="petit" onClick={() => setOtherOpen(true)}>
                  {texts.eaten.other}
                </Button>
                <Button
                  variant="blanc"
                  size="petit"
                  onClick={() => {
                    eaten.dismiss()
                    action.current?.focus()
                  }}
                >
                  {texts.eaten.close}
                </Button>
              </div>
            )}
            {state && (
              <OtherSheet
                open={otherOpen}
                onClose={() => setOtherOpen(false)}
                // § 12 : le lien ou le bouton qui l'a ouverte se retire pendant la note ; le focus va au bouton de la ligne, ou à la
                // bulle quand la ligne n'en offre plus (Popote au repos sans habitude : pas de « + Dessert »).
                afterClose={() => {
                  if (otherNoted.current) (action.current ?? bubble.current)?.focus()
                  otherNoted.current = false
                }}
                state={state}
                held={eaten.busy}
                onNote={(dish) => {
                  if (!eaten.noteOther(dish)) return
                  otherNoted.current = true
                  setOtherOpen(false)
                }}
              />
            )}
            {state && (
              <DessertSheet
                open={dessertOpen}
                onClose={() => {
                  setDessertOpen(false)
                  setOfferedSince(null)
                }}
                state={state}
                held={eaten.busy}
                onAdd={(habitId, items) => {
                  if (eaten.addDessert(habitId, items)) setDessertOpen(false)
                }}
              />
            )}
            {catchUp !== null && (
              <BubbleCatchUp
                target={catchUp.target}
                open={catchUp.open}
                onClose={() => setCatchUp({ ...catchUp, open: false })}
                // Noté, la question est réglée et son « Oui » est parti : le focus va à la bulle, qui dit la suite.
                afterClose={() => {
                  setCatchUp(null)
                  bubble.current?.focus()
                }}
              />
            )}
          </div>
        </div>
        <div className="flex flex-col gap-3 px-4 pt-4 pb-6">
          <MealRowView
            state={state}
            eaten={eaten}
            onStampArrive={celebrate}
            onDessert={
              nothingToSay
                ? null
                : () => {
                    setOfferedSince(performance.now())
                    setDessertOpen(true)
                  }
            }
            onOther={() => setOtherOpen(true)}
            actionRef={action}
            cancelRef={cancelLink}
          />
          <JourneyView journey={state?.journey} />
          <WorldsView state={state} />
        </div>
        {/* Le jet part de la photo du plat : son origine se mesure dans cette colonne, le parent positionné du calque. */}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
    </Screen>
  )
}

/** La série (« 7 jours ») ; à zéro, la date du jour de P1. Ce n'est pas un bouton. */
function Streak({ state }: { state: Today | undefined }) {
  if (state === undefined) return <span aria-hidden="true" className="squelette h-11 w-28 rounded-pastille" />
  return (
    <p className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">
      {state.streak.days > 0 ? (
        <>
          <Flamme className="size-5 fill-tomate stroke-2" />
          <span className="sr-seul">{texts.streak.label}</span>
          <span>{texts.streak.days(state.streak.days)}</span>
        </>
      ) : (
        formatDayHeader(state.day)
      )}
    </p>
  )
}
