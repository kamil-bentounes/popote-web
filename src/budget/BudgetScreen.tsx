import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { isJointConnected, useBudget, type BudgetState } from '../api/ressources/budget'
import { foyerOptions } from '../api/ressources/foyer'
import { useMoi } from '../api/ressources/moi'
import { budget as texts, type Phrase } from '../textes/budget'
import { operations } from '../textes/budget-operations'
import { usePopoteResting } from '../today/usePopoteView'
import { Avatar } from '../ui/Avatar'
import { Block } from '../ui/Block'
import { Enter } from '../ui/Enter'
import { Fleche, Roue } from '../ui/icones'
import { memberTone } from '../ui/memberTone'
import { Ground } from '../ui/Ground'
import { Pot } from '../ui/Pot'
import { Screen } from '../ui/Screen'
import { Sun } from '../ui/Sun'
import { useWideScreen } from '../ui/useWideScreen'
import { AdvanceCards } from './advances/AdvanceCards'
import { AdvanceToConfirm } from './advances/AdvanceToConfirm'
import { BudgetBubble, TieQuestion } from './BudgetBubble'
import { BudgetColumn } from './BudgetColumn'
import { formatDayHeader } from './calendar'
import { bubblePhrase, nameOf } from './phrases'
import { Posts } from './Posts'
import { RecentOperations } from './RecentOperations'
import { StrongPhrase } from './StrongPhrase'
import { TopBlock } from './TopBlock'
import { Transfers } from './Transfers'
import { useBudgetWrites, type BudgetWrites } from './useBudgetWrites'
import { usePendingProposal } from './usePendingProposal'
import { useRefusedChange } from './useRefusedChange'

/**
 * L'écran Budget, en lecture (spec du monde Budget, § 4 et § 6) : la marmite et sa bulle, le bloc du haut, les virements, les
 * postes. Tout vient de l'état que rend l'API ; l'écran n'additionne rien. Avant la réponse, il pose son décor et des formes vides,
 * sans aucun chiffre ; un budget à poser mène à « Poser le budget ».
 */
export function BudgetScreen() {
  const { data: me } = useMoi()
  // La couleur choisie dans « Notre foyer » change l'avatar partout (spec « Foyer et réglages », § 8) ; avant la lecture, celle par défaut.
  const myColorSlot = useQuery(foyerOptions).data?.members.find((member) => member.is_me)?.color_slot
  const { data: stateRead, isFetching: stateRereading } = useBudget()
  // Un budget « à poser » gardé d'une lecture passée peut avoir été posé depuis, sur « Poser le budget » même : l'écran attend sa
  // relecture avant d'y renvoyer, sinon les deux écrans se renverraient l'un à l'autre sur ce qu'ils ont gardé.
  const toPose = stateRead !== undefined && (stateRead.setup.state === 'not_posed' || stateRead.setup.state === 'drafting')
  const state = toPose ? undefined : stateRead
  // Le retour de « Tout valider » (§ 8) : la bulle le fête et le focus va au bloc du haut, qui dit ce que le rangement a changé. Le
  // drapeau se prend à l'arrivée et s'efface de l'historique : revenir plus tard par « Précédent » n'est plus ce retour-là.
  const router = useRouter()
  const [sorted] = useState(() => router.state.location.state.sorted === true)
  // Une avance que l'autre a dite pour moi passe avant la bulle du jour (§ 9) ; ma réponse s'y dit aussitôt, sans attendre la relecture
  // qui retire la question.
  const [answered, setAnswered] = useState<{ id: string; said: Phrase } | null>(null)
  useEffect(() => {
    // Les boutons de la question partent avec elle : le focus va à la réponse, plutôt que se perdre.
    if (answered) document.querySelector<HTMLElement>('[data-budget-bubble]')?.focus()
  }, [answered])
  useEffect(() => {
    if (router.state.location.state.sorted !== true) return
    void router.navigate({ to: '/budget', replace: true, resetScroll: false, state: (previous) => ({ ...previous, sorted: undefined }) })
  }, [router])
  const writes = useBudgetWrites()
  const proposal = usePendingProposal(state, stateRereading)
  const refused = useRefusedChange(state)
  const wide = useWideScreen()
  const resting = usePopoteResting()
  if (toPose && !stateRereading) return <Navigate to="/budget/poser" replace />
  const myName = me.display_name
  const read = state ? bubblePhrase(state, myName, proposal.status === 'read' ? proposal.detail : undefined, refused, resting) : null
  const phrase = read && sorted && state?.bubble?.situation === 'all_sorted' ? { ...read, strong: texts.bubble.justSorted } : read
  const first = state?.pending_for_me.advances_to_confirm[0]
  const toConfirm = first?.id === answered?.id ? undefined : first
  const question = toConfirm ? (
    <AdvanceToConfirm key={toConfirm.id} advance={toConfirm} onAnswered={(said) => setAnswered({ id: toConfirm.id, said })} />
  ) : answered ? (
    <StrongPhrase phrase={answered.said} />
  ) : undefined
  const bankTrouble = state?.bank.state === 'unreachable' || state?.bubble?.situation === 'bank_access_stopped'
  return (
    <Screen className="relative min-h-dvh overflow-clip">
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
            tone={myColorSlot === undefined ? undefined : memberTone(myColorSlot)}
            className="size-11.5 shrink-0 rounded-petit text-bouton"
          />
        </header>
        <div className="flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat={bankTrouble ? 'inquiet' : 'repos'} className="size-24 shrink-0" />
          <BudgetBubble state={state} phrase={phrase} loading={texts.loading} writes={writes} proposal={proposal} question={question} />
        </div>
        {state?.bubble?.situation === 'month_review' && (
          <div className="px-4 pt-2">
            <Link to="/budget/point" className="bouton">
              {texts.bubble.review}
            </Link>
          </div>
        )}
        <div className="flex flex-col gap-2.25 px-4 pt-3 pb-6 min-[900px]:grid min-[900px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] min-[900px]:items-start">
          {state ? <Blocks state={state} writes={writes} focusOnArrival={sorted} wide={wide} /> : <EmptyBlocks wide={wide} />}
        </div>
      </BudgetColumn>
    </Screen>
  )
}

// Sur PC, deux colonnes (§ 14) : à gauche ce qui reste, les virements, les avances et les postes ; à côté, les dernières opérations
// en tableau. Sur téléphone, une colonne, sans tableau : les opérations se rangent dans « À ranger ».
const COLUMN = 'flex flex-col gap-2.25'

interface BlocksProps {
  state: BudgetState
  writes: BudgetWrites
  focusOnArrival: boolean
  wide: boolean
}

function Blocks({ state, writes, focusOnArrival, wide }: BlocksProps) {
  // Avant le début, les virements n'ont rien à dire, sauf le premier mois une fois préparé : la bulle en dit le montant, la
  // liste ce qu'il comprend (§ 4, « Gardé pour plus tard »).
  const transfersHidden = state.to_finish?.mode === 'not_started' && state.transfers_focus !== 'next'
  return (
    <>
      <div className={COLUMN}>
        {state.to_finish && (
          <Enter rang={0}>
            <TopBlock state={state} block={state.to_finish} focusOnArrival={focusOnArrival} />
          </Enter>
        )}
        {state.setup.state !== 'paused' && !transfersHidden && (
          <Enter rang={1} className={COLUMN}>
            <TieQuestion state={state} writes={writes} />
            <Transfers state={state} />
          </Enter>
        )}
        {state.advances.length > 0 && (
          <Enter rang={2}>
            <AdvanceCards state={state} />
          </Enter>
        )}
        <Enter rang={2}>
          <Posts state={state} />
        </Enter>
        {state.personal.any_connected && (
          <Enter rang={3}>
            <Block className="p-0">
              <Link to="/budget/perso" className="lien flex items-center gap-2 px-3 py-2.25 text-libelle text-encre no-underline">
                <span className="flex-auto">{state.personal.mine.connected ? texts.posts.myAccount : texts.posts.partnerAccount(nameOf(state.partner))}</span>
                {state.personal.mine.to_sort > 0 && <span className="pastille">{texts.posts.myAccountToSort(state.personal.mine.to_sort)}</span>}
                <Fleche className="size-5 shrink-0" />
              </Link>
            </Block>
          </Enter>
        )}
        {/* Au téléphone, le tableau de PC n'est pas là : on rouvre les opérations du mois pour les corriger (§ 8). */}
        {!wide && isJointConnected(state.bank) && (
          <Enter rang={3}>
            <Block className="p-0">
              <Link to="/budget/operations" className="lien flex items-center justify-between gap-2 px-3 py-2.25 text-libelle text-encre no-underline">
                {operations.latestHeading}
                <Fleche className="size-5 shrink-0" />
              </Link>
            </Block>
          </Enter>
        )}
      </div>
      {wide && (
        <Enter rang={1}>
          <RecentOperations month={state.month} />
        </Enter>
      )}
    </>
  )
}

/** Les formes des blocs, sans un chiffre : rien d'inventé avant que l'API réponde. */
function EmptyBlocks({ wide }: { wide: boolean }) {
  return (
    <>
      <div aria-hidden="true" className={COLUMN}>
        <div className="squelette h-32" />
        <div className="squelette h-16" />
        <div className="squelette h-48" />
      </div>
      {wide && <div aria-hidden="true" className="squelette h-48" />}
    </>
  )
}
