import { Link } from '@tanstack/react-router'
import { useToday, type Today } from '../api/ressources/today'
import { formatDayHeader } from '../budget/calendar'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { Avatar } from '../ui/Avatar'
import { Bubble } from '../ui/Bubble'
import { Ground } from '../ui/Ground'
import { Flamme } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { greetingPhrase } from './greeting'
import { JourneyView } from './Journey'
import { MealRowView } from './MealRow'
import { WorldsView } from './Worlds'

// Le système n'a que deux teintes de personne : la première place du foyer garde le jaune, la deuxième prend le rose et la menthe
// (captures 08 et 34). Au-delà, les places alternent (QUESTION posée au propriétaire).
const isSecondColor = (state: Today | undefined) => state !== undefined && state.person.color_slot % 2 === 0

/**
 * L'accueil (spec, § 4) : la série, Popote et sa salutation, le repas du moment, la journée et les quatre tuiles. Le jour, le repas
 * et le moment de la salutation viennent de P1 : l'écran ne lit jamais l'horloge de l'appareil. Avant la réponse, l'en-tête et la
 * marmite sont là, le reste a sa forme vide (§ 8).
 */
export function HomeScreen() {
  const { data: state } = useToday()
  const second = isSecondColor(state)
  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun variant={second ? 'rose' : undefined} />
      <Ground className="top-58" />
      {/* Une colonne à la largeur de la barre, jusqu'aux deux colonnes du PC (H8). */}
      <div className="relative z-10 mx-auto max-w-140">
        <header className="flex items-center gap-2 px-4 pt-4">
          <h1 className="sr-seul">{texts.heading}</h1>
          <Streak state={state} />
          <Link to="/compte" aria-label={texts.account} className="ml-auto shrink-0 rounded-petit">
            {state === undefined ? (
              <span aria-hidden="true" className="squelette block size-11.5 rounded-petit" />
            ) : (
              <Avatar
                name={state.person.first_name}
                letter={state.person.first_name.charAt(0).toLocaleUpperCase('fr')}
                tone={second ? 'menthe' : 'jaune'}
                className="size-11.5 rounded-petit text-bouton"
              />
            )}
          </Link>
        </header>
        <div className="flex min-h-43 items-center gap-2 pr-4 pl-3">
          <Pot etat="repos" className="size-35 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {state === undefined ? <span aria-hidden="true" className="squelette block h-5 w-40" /> : <StrongPhrase phrase={greetingPhrase(state)} />}
          </Bubble>
        </div>
        <div className="flex flex-col gap-3 px-4 pt-4 pb-6">
          <MealRowView state={state} />
          <JourneyView journey={state?.journey} />
          <WorldsView state={state} />
        </div>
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
