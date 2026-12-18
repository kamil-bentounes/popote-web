import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useId, useRef, useState } from 'react'
import { useCookingState, type CookingState, type OpenSession } from '../api/ressources/cooking'
import { recentRecipesOptions } from '../api/ressources/recipes'
import { parisToday } from '../budget/calendar'
import { StrongPhrase } from '../budget/StrongPhrase'
import { RecipeTile } from '../recipes/RecipeTile'
import { cooking as texts } from '../textes/cooking'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Ground } from '../ui/Ground'
import { Fleche } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sheet } from '../ui/Sheet'
import { Sun } from '../ui/Sun'
import { useBackCloses } from '../ui/useBackCloses'
import { bubbleAction, bubblePhrase, sessionNames } from './phrases'
import { isBeforeCooking } from './places'
import { SessionCard } from './SessionCard'
import { SessionSheet } from './SessionSheet'

const BACK =
  'lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

/**
 * L'entrée du monde (spec du monde Cuisiner, § 5) : Popote et la chose à faire, les sessions ouvertes, « Nouvelle session » et « Mes
 * recettes ». Tout vient de l'état que rend l'API ; avant sa réponse, le décor, « Nouvelle session » et des formes vides.
 */
export function CookingScreen() {
  // La pause se dit par rapport au moment où l'état a été lu : l'API ne donne pas son heure ici.
  const { data: state, dataUpdatedAt } = useCookingState()
  const navigate = useNavigate()
  const newSession = useRef<HTMLButtonElement>(null)
  const [askMenu, setAskMenu] = useState(false)
  useBackCloses('menuOpen', askMenu, () => setAskMenu(false))
  // La session du « … » reste gardée après sa fermeture : une session annulée quitte la liste pendant que la feuille redescend.
  const [managed, setManaged] = useState<OpenSession | null>(null)
  const [managing, setManaging] = useState(false)
  const menuSession = state?.sessions.find((session) => session.state === 'menu')
  const nameOf = sessionNames(state?.sessions ?? [], parisToday())

  const startNew = () => {
    if (menuSession === undefined) void navigate({ to: '/cuisiner/nouvelle' })
    else setAskMenu(true)
  }

  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun />
      <Ground className="top-66" />
      <div className="relative z-10 mx-auto flex w-full max-w-180 flex-col gap-3 px-4 pt-4 pb-8">
        <header className="flex items-center gap-2">
          <Link to="/" aria-label={texts.backHome} className={BACK}>
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{texts.heading}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2">
          <Pot etat="repos" className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            {state === undefined ? texts.loading : <StrongPhrase phrase={bubblePhrase(state.bubble, dataUpdatedAt)} />}
          </Bubble>
        </div>
        {state !== undefined && <BubbleButton state={state} />}
        <div className="flex flex-col gap-3 pt-14">
          {state === undefined ? (
            <div aria-hidden="true" className="flex flex-col gap-3">
              <div className="squelette h-28" />
              <div className="squelette h-28" />
            </div>
          ) : (
            state.sessions.length > 0 && (
              <ul aria-label={texts.sessions} className="flex flex-col gap-3">
                {state.sessions.map((session) => (
                  <li key={session.id}>
                    <SessionCard
                      session={session}
                      name={nameOf(session)}
                      onMore={
                        isBeforeCooking(session.state)
                          ? () => {
                              setManaged(session)
                              setManaging(true)
                            }
                          : undefined
                      }
                    />
                  </li>
                ))}
              </ul>
            )
          )}
          <Button ref={newSession} variant="jaune" onClick={startNew}>
            {texts.newSession}
          </Button>
          <MyRecipes />
        </div>
      </div>
      {managed !== null && (
        <SessionSheet
          session={managed}
          name={nameOf(managed)}
          open={managing}
          close={() => setManaging(false)}
          afterCancel={() => newSession.current?.focus()}
        />
      )}
      <Sheet open={askMenu} onClose={() => setAskMenu(false)} title={texts.menuOpen.title}>
        <p className="text-texte">{texts.menuOpen.question}</p>
        <div className="mt-5 flex flex-col gap-3">
          {menuSession !== undefined && (
            <Link to="/cuisiner/session/$id/menu" params={{ id: menuSession.id }} className="bouton">
              {texts.menuOpen.resume}
            </Link>
          )}
          <Link to="/cuisiner/nouvelle" search={{ another: true }} className="bouton bouton--blanc">
            {texts.menuOpen.another}
          </Link>
        </div>
      </Sheet>
    </Screen>
  )
}

/** Le bouton de la bulle : la chose à faire, à son écran. */
function BubbleButton({ state }: { state: CookingState }) {
  const action = bubbleAction(state.bubble)
  if (action === null) return null
  switch (action.to) {
    case 'session':
      return (
        <Link to="/cuisiner/session/$id" params={{ id: action.id }} className="bouton self-start">
          {action.label}
        </Link>
      )
    case 'courses':
      return (
        <Link to="/courses" className="bouton self-start">
          {action.label}
        </Link>
      )
  }
}

/**
 * « Mes recettes » : les dernières ajoutées ou cuisinées en vignettes, la liste de toutes (§ 7) et l'ajout (§ 8). Les vignettes ne
 * sont qu'un raccourci : avant leur lecture, ou si elle échoue, la section garde ses deux liens.
 */
function MyRecipes() {
  const heading = useId()
  const { data: recent } = useQuery(recentRecipesOptions)
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3 pt-4">
      <h2 id={heading} className="titre text-titre-s">
        {texts.myRecipes}
      </h2>
      {recent !== undefined && recent.items.length > 0 && (
        <ul aria-label={texts.latestRecipes} className="grid grid-cols-2 gap-3 min-[600px]:grid-cols-4">
          {recent.items.map((recipe, index) => (
            <RecipeTile key={recipe.id} recipe={recipe} rank={index} heading="h3" />
          ))}
        </ul>
      )}
      <Link to="/recettes" className="bouton bouton--blanc">
        {texts.allRecipes}
      </Link>
      <Link to="/recettes/ajouter" className="bouton bouton--blanc">
        {texts.addRecipe}
      </Link>
    </section>
  )
}
