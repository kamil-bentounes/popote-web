import { Link, Navigate } from '@tanstack/react-router'
import { useBudget, type BudgetState } from '../api/ressources/budget'
import { useMoi } from '../api/ressources/moi'
import { budget as texts } from '../textes/budget'
import { Avatar } from '../ui/Avatar'
import { Block } from '../ui/Block'
import { Enter } from '../ui/Enter'
import { Fleche, Roue } from '../ui/icones'
import { Ground } from '../ui/Ground'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { BudgetBubble, TieQuestion } from './BudgetBubble'
import { BudgetColumn } from './BudgetColumn'
import { formatDayHeader } from './calendar'
import { bubblePhrase } from './phrases'
import { Posts } from './Posts'
import { TopBlock } from './TopBlock'
import { Transfers } from './Transfers'
import { useBudgetWrites, type BudgetWrites } from './useBudgetWrites'

/**
 * L'écran Budget, en lecture (spec du monde Budget, § 4 et § 6) : la marmite et sa bulle, le bloc du haut, les virements, les
 * postes. Tout vient de l'état que rend l'API ; l'écran n'additionne rien. Avant la réponse, il pose son décor et des formes vides,
 * sans aucun chiffre ; un budget à poser mène à « Poser le budget ».
 */
export function BudgetScreen() {
  const { data: me } = useMoi()
  const { data: state } = useBudget()
  const writes = useBudgetWrites()
  if (state && (state.setup.state === 'not_posed' || state.setup.state === 'drafting')) return <Navigate to="/budget/poser" replace />
  const myName = me.display_name
  const phrase = state ? bubblePhrase(state, myName) : null
  const bankTrouble = state?.bank.state === 'unreachable' || state?.bubble?.situation === 'bank_access_stopped'
  return (
    <Screen className="relative min-h-dvh overflow-hidden">
      <Sun />
      <Ground className="top-57.5" />
      <BudgetColumn wide>
        <header className="flex items-center gap-2 px-4 pt-4">
          <Link to="/" aria-label={texts.backToHome} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="sr-seul">{texts.heading}</h1>
          {state && <p className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{formatDayHeader(state.today)}</p>}
          <Link to="/budget/reglages" aria-label={texts.settings} className="lien ml-auto grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Roue className="size-5" />
          </Link>
          <Avatar
            name={myName ?? texts.you}
            letter={(myName ?? me.email ?? texts.you).charAt(0).toUpperCase()}
            className="size-11.5 shrink-0 rounded-petit text-bouton"
          />
        </header>
        <div className="flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat={bankTrouble ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
          <BudgetBubble state={state} phrase={phrase} loading={texts.loading} writes={writes} />
        </div>
        <div className="flex flex-col gap-2.25 px-4 pt-3 pb-6 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start">
          {state ? <Blocks state={state} writes={writes} /> : <EmptyBlocks />}
        </div>
      </BudgetColumn>
    </Screen>
  )
}

// Sur PC, deux colonnes (§ 14) : à gauche ce qui reste et les virements, à droite les postes. Sur téléphone, elles se suivent.
const COLUMN = 'flex flex-col gap-2.25'

function Blocks({ state, writes }: { state: BudgetState; writes: BudgetWrites }) {
  const notStarted = state.to_finish?.mode === 'not_started'
  return (
    <>
      <div className={COLUMN}>
        {state.to_finish && (
          <Enter rang={0}>
            <TopBlock state={state} block={state.to_finish} />
          </Enter>
        )}
        {state.setup.state !== 'paused' && !notStarted && (
          <Enter rang={1} className={COLUMN}>
            <TieQuestion state={state} writes={writes} />
            <Transfers state={state} />
          </Enter>
        )}
      </div>
      <div className={COLUMN}>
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
      </div>
    </>
  )
}

/** Les formes des blocs, sans un chiffre : rien d'inventé avant que l'API réponde. */
function EmptyBlocks() {
  return (
    <>
      <div aria-hidden="true" className={COLUMN}>
        <div className="squelette h-32" />
        <div className="squelette h-16" />
      </div>
      <div aria-hidden="true" className={COLUMN}>
        <div className="squelette h-48" />
      </div>
    </>
  )
}
