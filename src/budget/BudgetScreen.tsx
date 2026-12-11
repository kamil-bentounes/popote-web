import { Link, Navigate, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useBudget, type BudgetState } from '../api/ressources/budget'
import { useMoi } from '../api/ressources/moi'
import { budget as texts } from '../textes/budget'
import { Avatar } from '../ui/Avatar'
import { Block } from '../ui/Block'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Enter } from '../ui/Enter'
import { Fleche } from '../ui/icones'
import { Ground } from '../ui/Ground'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { formatDayHeader } from './calendar'
import { WriteLine } from './operations/WriteLine'
import { bubblePhrase } from './phrases'
import { Posts } from './Posts'
import { StrongPhrase } from './StrongPhrase'
import { TopBlock } from './TopBlock'
import { Transfers } from './Transfers'
import { useAnswer } from './useAnswer'

/**
 * L'écran Budget, en lecture (spec du monde Budget, § 4 et § 6) : la marmite et sa bulle, le bloc du haut, les virements, les
 * postes. Tout vient de l'état que rend l'API ; l'écran n'additionne rien. Avant la réponse, il pose son décor et des formes vides,
 * sans aucun chiffre ; un budget à poser mène à « Poser le budget ».
 */
export function BudgetScreen() {
  const { data: me } = useMoi()
  const { data: state } = useBudget()
  // Le retour de « Tout valider » (§ 8) : la bulle le fête et le focus va au bloc du haut, qui dit ce que le rangement a changé. Le
  // drapeau se prend à l'arrivée et s'efface de l'historique : revenir plus tard par « Précédent » n'est plus ce retour-là.
  const router = useRouter()
  const [sorted] = useState(() => router.state.location.state.sorted === true)
  const bubbleRef = useRef<HTMLParagraphElement>(null)
  const answer = useAnswer(() => bubbleRef.current?.focus())
  useEffect(() => {
    if (router.state.location.state.sorted !== true) return
    void router.navigate({ to: '/budget', replace: true, resetScroll: false, state: (previous) => ({ ...previous, sorted: undefined }) })
  }, [router])
  if (state && (state.setup.state === 'not_posed' || state.setup.state === 'drafting')) return <Navigate to="/budget/poser" replace />
  const myName = me.display_name
  const read = state ? bubblePhrase(state, myName) : null
  const phrase = read && sorted && state?.bubble?.situation === 'all_sorted' ? { ...read, strong: texts.bubble.justSorted } : read
  const bankTrouble = state?.bank.state === 'unreachable' || state?.bubble?.situation === 'bank_access_stopped'
  // La proposition de l'autre pour le reste se répond ici ; celle d'un changement du plan a son propre écran (§ 12.1).
  const proposal = state?.bubble?.situation === 'plan_change_to_answer' && state.pending_for_me.proposal?.kind === 'leftover' ? state.pending_for_me.proposal : null
  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun />
      <Ground className="top-57.5" />
      <header className="relative z-10 flex items-center gap-2 px-4 pt-4">
        <Link to="/" aria-label={texts.backToHome} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
          <Fleche className="size-5 rotate-180" />
        </Link>
        <h1 className="sr-seul">{texts.heading}</h1>
        {state && <p className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{formatDayHeader(state.today)}</p>}
        <Avatar
          name={myName ?? texts.you}
          letter={(myName ?? me.email ?? texts.you).charAt(0).toUpperCase()}
          className="ml-auto size-11.5 shrink-0 rounded-petit text-bouton"
        />
      </header>
      <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
        <Pot etat={bankTrouble ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
        <Bubble ref={bubbleRef} tabIndex={-1} announce className="min-w-0 flex-auto text-texte">
          {state === undefined ? texts.loading : phrase && <StrongPhrase phrase={phrase} />}
          {state?.bubble?.situation === 'to_sort' && (
            <>
              {' '}
              <Link to="/budget/operations" className="lien font-extrabold">
                {texts.bubble.see}
              </Link>
            </>
          )}
        </Bubble>
      </div>
      {state?.bubble?.situation === 'month_review' && (
        <div className="relative z-10 px-4 pt-2">
          <Link to="/budget/point" className="bouton">
            {texts.bubble.review}
          </Link>
        </div>
      )}
      {(proposal !== null || answer.failure !== null || answer.pending) && (
        <div className="relative z-10 flex flex-col gap-2 px-4 pt-2">
          {proposal !== null && (
            <div className="grid grid-cols-2 gap-2">
              <Button busy={answer.busy} onClick={() => answer.answer(proposal.id, 'accept')}>
                {texts.bubble.accept}
              </Button>
              <Button variant="blanc" busy={answer.busy} onClick={() => answer.answer(proposal.id, 'refuse')}>
                {texts.bubble.refuse}
              </Button>
            </div>
          )}
          <WriteLine name="answer" pending={answer.pending} failure={answer.failure?.status} onRetry={answer.retry} onVerify={answer.verify} />
        </div>
      )}
      <div className="relative z-10 flex flex-col gap-2.25 px-4 pt-3 pb-6">{state ? <Blocks state={state} focusOnArrival={sorted} /> : <EmptyBlocks />}</div>
    </Screen>
  )
}

function Blocks({ state, focusOnArrival }: { state: BudgetState; focusOnArrival: boolean }) {
  const notStarted = state.to_finish?.mode === 'not_started'
  return (
    <>
      {state.to_finish && (
        <Enter rang={0}>
          <TopBlock state={state} block={state.to_finish} focusOnArrival={focusOnArrival} />
        </Enter>
      )}
      {state.setup.state !== 'paused' && !notStarted && (
        <Enter rang={1}>
          <Transfers state={state} />
        </Enter>
      )}
      <Enter rang={2}>
        <Posts state={state} />
      </Enter>
      {state.personal.any_connected && (
        <Enter rang={3}>
          <Block className="flex items-center justify-between gap-2 px-3 py-2.25 text-libelle">
            <span>{texts.posts.myAccount}</span>
            {state.personal.mine.to_sort > 0 && <span className="pastille">{texts.posts.myAccountToSort(state.personal.mine.to_sort)}</span>}
          </Block>
        </Enter>
      )}
    </>
  )
}

/** Les formes des blocs, sans un chiffre : rien d'inventé avant que l'API réponde. */
function EmptyBlocks() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-2.25">
      <div className="squelette h-32" />
      <div className="squelette h-16" />
      <div className="squelette h-48" />
    </div>
  )
}
