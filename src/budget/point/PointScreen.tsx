import { useQuery } from '@tanstack/react-query'
import { Link, Navigate } from '@tanstack/react-router'
import { useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { useBudget, type BudgetState } from '../../api/ressources/budget'
import { leftoverOptions, type CurrentLeftover, type LeftoverChoice, type LeftoverQuestion } from '../../api/ressources/budget-leftover'
import { isNoReview, useReview, type MonthReview, type ShortfallChoice } from '../../api/ressources/budget-point'
import { budget as budgetTexts } from '../../textes/budget'
import { point as texts } from '../../textes/budget-point'
import { Block } from '../../ui/Block'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { Confetti } from '../../ui/Confetti'
import { Enter } from '../../ui/Enter'
import { Fleche } from '../../ui/icones'
import { Ground } from '../../ui/Ground'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Sun } from '../../ui/Sun'
import { formatAmount, formatNumber } from '../amount'
import { formatMonth, formatParisDayIn, formatReadAt } from '../calendar'
import { WriteLine } from '../operations/WriteLine'
import { nameOf } from '../phrases'
import { StrongPhrase } from '../StrongPhrase'
import { useAnswer } from '../useAnswer'
import { canRefresh, refreshLine, useRefresh } from '../useRefresh'
import {
  bubblePhrase,
  isWaiting,
  leftoverChoices,
  leftoverPhrase,
  needsShortfallChoice,
  receivedProposal,
  shortfallChoices,
  shortfallPhrase,
  waitsForTransfers,
  type PointView,
} from './phrases'
import { useReviewWrite } from './useReviewWrite'

/**
 * « Le point du mois » (spec du monde Budget, § 10), en deux temps comme l'API : le mois clos, ses postes, le coussin et, s'il a
 * manqué, « Verser plus » ou « Prendre sur le coussin », puis le bouton du bas qui valide le point. La validation ouvre la question
 * du reste (trois réponses) ; une réponse, comme « Verser plus », est une proposition que l'autre accepte. L'écran ne calcule rien :
 * chaque montant, chaque part et chaque mois viennent de l'API.
 */
export function PointScreen() {
  const { data: budget } = useBudget()
  const { data: current } = useQuery({ ...leftoverOptions, throwOnError: (_error, query) => query.state.data === undefined })
  if (budget === undefined || current === undefined) return <Frame heading={texts.headingLoading} bubble={texts.loading} />
  const month = monthToShow(budget.review, current.leftover)
  if (month === null) return <Navigate to="/budget" replace />
  return <MonthPoint openedOn={month} budget={budget} current={current} />
}

/** Le point que montre le budget ; quand seule sa question du reste attend, celui de son dernier mois. Nul sans point dû. */
function monthToShow(review: BudgetState['review'], question: LeftoverQuestion | null): string | null {
  if (review.state !== 'due' && review.state !== 'done') return null
  if (review.reason === 'leftover' && question !== null) return question.months.at(-1) ?? review.month
  return review.month
}

function MonthPoint({ openedOn, budget, current }: { openedOn: string; budget: BudgetState; current: CurrentLeftover }) {
  // Épinglé à l'ouverture : valider déplace le point du budget (vers la question du reste, ou vers le mois rangé), pas l'écran.
  const [month] = useState(openedOn)
  const { data: review, error } = useReview(month)
  const bubbleRef = useRef<HTMLParagraphElement>(null)
  const bubbleId = useId()
  const [leftoverChoice, setLeftoverChoice] = useState<LeftoverChoice | null>(null)
  const [always, setAlways] = useState(false)
  const [shortfallPick, setShortfallPick] = useState<ShortfallChoice | null>(null)
  // Le jet part du bouton du bas, mesuré au toucher : le point validé l'a retiré quand la fête commence.
  const launchFrom = useRef({ x: 0, y: 0 })
  const [confetti, setConfetti] = useState({ count: 0, origin: { x: 0, y: 0 } })

  const focusBubble = () => bubbleRef.current?.focus()
  const write = useReviewWrite((monthSettled) => {
    setLeftoverChoice(null)
    setShortfallPick(null)
    if (monthSettled) setConfetti(({ count }) => ({ count: count + 1, origin: launchFrom.current }))
    focusBubble()
  })
  const answer = useAnswer(focusBubble)

  if (error && isNoReview(error) && review === undefined) return <Navigate to="/budget" replace />
  const heading = texts.heading(formatMonth(month))
  if (review === undefined) return <Frame heading={heading} bubble={texts.loading} bubbleRef={bubbleRef} bubbleId={bubbleId} />

  const view: PointView = {
    review,
    question: current.leftover,
    rule: current.rule,
    partner: nameOf(budget.partner),
    nextPrepareOn: budget.calendar.next_prepare_on,
  }
  // Sans nouveau choix, celui déjà décidé (par l'un ou l'autre) tient, tant que l'API le propose encore.
  const standing = review.decision && shortfallChoices(review).includes(review.decision.choice) ? review.decision.choice : null
  const shortfallChoice = shortfallPick ?? standing
  const failure = answer.failure ?? write.failure

  return (
    <Frame heading={heading} bubble={<StrongPhrase phrase={bubblePhrase(view)} />} bubbleRef={bubbleRef} bubbleId={bubbleId}>
      <Enter rang={0}>
        <Posts review={review} />
      </Enter>
      <Figures review={review} budget={budget} />
      <Enter rang={1}>
        <Decide
          view={view}
          bubbleId={bubbleId}
          leftoverChoice={leftoverChoice}
          onLeftover={setLeftoverChoice}
          always={always}
          onAlways={setAlways}
          shortfallChoice={shortfallChoice}
          onShortfall={setShortfallPick}
          answer={answer}
        />
      </Enter>
      <WriteLine
        name="point"
        pending={write.pending || answer.pending}
        failure={failure?.status}
        said={failure !== null && 'said' in failure ? failure.said : undefined}
        onRetry={() => (answer.failure ? answer.retry() : write.retry())}
        onVerify={() => (answer.failure ? answer.verify() : write.verify())}
      />
      <Bottom
        view={view}
        busy={write.busy}
        leftoverChoice={leftoverChoice}
        shortfallChoice={shortfallChoice}
        onValidate={(button) => {
          launchFrom.current = { x: button.offsetLeft + button.offsetWidth / 2, y: button.offsetTop }
          write.validate(review, needsShortfallChoice(review) ? shortfallChoice : null)
        }}
        onPropose={(question, choice) => write.propose(question, { choice, always })}
      />
      {/* Le jet part du bouton : son origine se mesure dans cette colonne, le parent positionné du calque. */}
      <Confetti declencheur={confetti.count} origine={confetti.origin} />
    </Frame>
  )
}

/** L'en-tête, la bulle et la colonne : posés avant la réponse, la bulle dit qu'elle lit. */
function Frame({
  heading,
  bubble,
  bubbleRef,
  bubbleId,
  children,
}: {
  heading: string
  bubble: ReactNode
  bubbleRef?: Ref<HTMLParagraphElement>
  bubbleId?: string
  children?: ReactNode
}) {
  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun variant="rose" />
      <Ground className="top-54" />
      <header className="relative z-10 flex items-center gap-2 px-4 pt-4">
        <Link
          to="/budget"
          aria-label={texts.backToBudget}
          className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit"
        >
          <Fleche className="size-5 rotate-180" />
        </Link>
        <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{heading}</h1>
      </header>
      <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
        <Pot etat="repos" className="size-24 shrink-0" />
        <Bubble ref={bubbleRef} id={bubbleId} tabIndex={-1} announce className="min-w-0 flex-auto text-texte">
          {bubble}
        </Bubble>
      </div>
      <div className="relative z-10 flex flex-col gap-2.75 px-4 pt-3 pb-6">{children ?? <div aria-hidden="true" className="squelette h-64" />}</div>
    </Screen>
  )
}

/** « −30 » sous le prévu, « +24 » au-delà, « pile » : le signe est écrit d'après l'API, l'écart n'est jamais calculé ici. */
function Gap({ cents }: { cents: number }) {
  const pill = 'pastille shrink-0 px-2.25 py-0.5 text-pastille font-extrabold'
  if (cents === 0) return <span className={classes(pill, 'bg-menthe-pale')}>{texts.even}</span>
  const written = formatAmount(Math.abs(cents))
  return (
    <span className={classes(pill, cents < 0 ? 'bg-menthe-pale' : 'bg-tomate-pale')}>
      <span aria-hidden="true">{`${cents < 0 ? '\u2212' : '+'}${formatNumber(Math.abs(cents))}`}</span>{' '}
      <span className="sr-seul">{cents < 0 ? texts.under(written) : texts.over(written)}</span>
    </span>
  )
}

function PostRow({ label, figures, gap }: { label: string; figures: string; gap?: number }) {
  return (
    <li className="flex items-center gap-2 border-t-[2.5px] border-filet py-2 first:border-t-0">
      <span className="mr-auto min-w-0">{label}</span> <span className="titre whitespace-nowrap">{figures}</span>
      {gap !== undefined && (
        <>
          {' '}
          <Gap cents={gap} />
        </>
      )}
    </li>
  )
}

const spentOfPlanned = (spent: number, planned: number) => budgetTexts.posts.spentOfPlanned(formatNumber(spent), formatAmount(planned))

/** Les charges fixes n'ont pas d'écart au contrat : « pile » quand le compté est le prévu, sinon les deux, sans rien calculer. */
function FixedRow({ fixed }: { fixed: MonthReview['fixed'] }) {
  const { planned, counted } = fixed
  if (counted.amount_cents === planned.amount_cents) return <PostRow label={texts.fixed} figures={formatAmount(counted.amount_cents)} gap={0} />
  return <PostRow label={texts.fixed} figures={spentOfPlanned(counted.amount_cents, planned.amount_cents)} />
}

/** Ce qui est rangé « Autre », net : sans sa ligne, une rentrée ferait un reste que les postes n'expliquent pas. */
function OtherRow({ cents }: { cents: number }) {
  if (cents === 0) return null
  if (cents > 0) return <PostRow label={texts.otherSpent} figures={formatAmount(cents)} />
  return <PostRow label={texts.otherReceived} figures={`+${formatAmount(-cents)}`} />
}

function Posts({ review }: { review: MonthReview }) {
  return (
    <Block className="px-3.5 py-1 text-effet">
      <ul aria-label={texts.postsHeading(formatMonth(review.month))}>
        {review.posts.map((post) => (
          <PostRow key={post.charge_id} label={post.label} figures={spentOfPlanned(post.spent.amount_cents, post.planned.amount_cents)} gap={post.gap.amount_cents} />
        ))}
        <FixedRow fixed={review.fixed} />
        <OtherRow cents={review.other.amount_cents} />
      </ul>
      <p className="border-t-[2.5px] border-filet py-2 text-note">{cushionLine(review)}</p>
    </Block>
  )
}

/**
 * Le coussin est un solde, pas celui du mois : avant la validation, il compte le reste pas repris en plus de ce qu'il tenait, qui en
 * est une part ; validé, un manque a pu en sortir depuis, et la part dépasserait le tout. Il se dit alors à part.
 */
function cushionLine({ cushion, untaken_to_cushion: untaken, state }: MonthReview): string {
  const amount = formatAmount(cushion.amount_cents)
  if (untaken.amount_cents === 0) return texts.cushion(amount)
  return (state === 'due' ? texts.cushionWithUntaken : texts.cushionThenUntaken)(amount, formatAmount(untaken.amount_cents))
}

/**
 * « Chiffres lus le 30 à 21 h » : seulement quand le point n'est pas validé et que le compte n'a pas été lu depuis la fin du mois.
 * « Actualiser » relit la banque, puis le point ; la ligne qui dit ce que la demande a donné reste posée pour s'annoncer.
 */
function Figures({ review, budget }: { review: MonthReview; budget: BudgetState }) {
  const { refresh, busy, paused, outcome } = useRefresh()
  const readable = canRefresh(budget.bank)
  const readAt = review.figures_outdated ? review.figures_read_at : null
  return (
    <>
      {readAt !== null && (
        <p className="flex flex-wrap items-center gap-x-2 text-pastille texte-doux">
          {texts.readOn(formatParisDayIn(readAt, review.month), formatReadAt(readAt, budget.today).time)}{' '}
          {readable && (
            <Button variant="blanc" size="petit" busy={busy} pause={paused} onClick={refresh}>
              {texts.refresh}
            </Button>
          )}
        </p>
      )}
      {readable && <output className="text-note">{busy ? budgetTexts.top.refresh.reading : outcome && refreshLine(outcome)}</output>}
    </>
  )
}

interface DecideProps {
  view: PointView
  bubbleId: string
  leftoverChoice: LeftoverChoice | null
  onLeftover: (choice: LeftoverChoice) => void
  always: boolean
  onAlways: (always: boolean) => void
  shortfallChoice: ShortfallChoice | null
  onShortfall: (choice: ShortfallChoice) => void
  answer: ReturnType<typeof useAnswer>
}

/** Ce qui se décide : le renvoi vers les opérations à ranger, la proposition de l'autre, le manque, puis la question du reste. */
function Decide({ view, bubbleId, leftoverChoice, onLeftover, always, onAlways, shortfallChoice, onShortfall, answer }: DecideProps) {
  const { review, question } = view
  const received = receivedProposal(view)
  // Sans réponse, la somme reste mise de côté : la pastille la rappelle, sans autre relance.
  const waiting = isWaiting(question) && (
    <p className="pastille self-start bg-jaune-pale px-3 py-1 text-note font-extrabold">{texts.toDecide(formatAmount(question.amount.amount_cents))}</p>
  )
  let asked: ReactNode = null
  if (review.state === 'due' && review.to_sort_count > 0) {
    asked = (
      <Block className="px-3.5 py-3 text-effet">
        <p>
          <StrongPhrase phrase={texts.toSortFirst(review.to_sort_count)} />{' '}
          <Link to="/budget/operations" className="lien font-extrabold">
            {texts.see}
          </Link>
        </p>
      </Block>
    )
  } else if (received !== null) {
    asked = (
      <div className="grid grid-cols-2 gap-2">
        <Button busy={answer.busy} onClick={() => answer.answer(received, 'accept')}>
          {texts.answer.accept}
        </Button>
        <Button variant="blanc" busy={answer.busy} onClick={() => answer.answer(received, 'refuse')}>
          {texts.answer.refuse}
        </Button>
      </div>
    )
  } else if (review.state === 'due' && !waitsForTransfers(review) && needsShortfallChoice(review)) {
    asked = (
      <Question
        labelledBy={bubbleId}
        choices={shortfallChoices(review).map((choice) => [choice, choice === 'pay_more' ? texts.shortfall.payMore : texts.shortfall.cover] as const)}
        chosen={shortfallChoice}
        onChoose={onShortfall}
        said={shortfallChoice && <StrongPhrase phrase={shortfallPhrase(review, shortfallChoice)} />}
      />
    )
  } else if (review.state === 'done' && question?.state === 'to_decide') {
    asked = (
      <Question
        heading={texts.leftover.question(formatAmount(question.amount.amount_cents))}
        choices={leftoverChoices(question).map((choice) => [choice, texts.leftover[choice]] as const)}
        chosen={leftoverChoice}
        onChoose={onLeftover}
        said={leftoverChoice && <StrongPhrase phrase={leftoverPhrase(question, leftoverChoice)} />}
      >
        <label className="flex min-h-11 items-center gap-2.5 self-start text-effet">
          <input type="checkbox" className="size-5" checked={always} onChange={(event) => onAlways(event.target.checked)} />
          {texts.leftover.always}
        </label>
      </Question>
    )
  }
  if (!waiting && asked === null) return null
  return (
    <div className="flex flex-col gap-2.75">
      {waiting}
      {asked}
    </div>
  )
}

function Question<Choice extends string>({
  heading,
  labelledBy,
  choices,
  chosen,
  onChoose,
  said,
  children,
}: {
  heading?: string
  /** Le manque n'a pas de titre : la bulle le dit (« Novembre a coûté 48 € de plus. »), elle nomme le groupe. */
  labelledBy?: string
  choices: readonly (readonly [Choice, string])[]
  chosen: Choice | null
  onChoose: (choice: Choice) => void
  said: React.ReactNode
  children?: React.ReactNode
}) {
  const headingId = useId()
  const saidId = useId()
  return (
    <fieldset aria-labelledby={labelledBy ?? headingId} className="bloc flex min-w-0 flex-col gap-2.5 px-3.5 py-3">
      {heading !== undefined && (
        <h2 id={headingId} className="text-texte font-extrabold">
          {heading}
        </h2>
      )}
      <div className="flex flex-wrap gap-2">
        {choices.map(([value, name]) => (
          <Button
            key={value}
            variant={chosen === value ? 'jaune' : 'blanc'}
            size="petit"
            aria-pressed={chosen === value}
            aria-describedby={chosen === value ? saidId : undefined}
            onClick={() => onChoose(value)}
          >
            {name}
          </Button>
        ))}
      </div>
      {children}
      {said && (
        <p id={saidId} data-choice-phrase="" className="text-note">
          {said}
        </p>
      )}
    </fieldset>
  )
}

interface BottomProps {
  view: PointView
  busy: boolean
  leftoverChoice: LeftoverChoice | null
  shortfallChoice: ShortfallChoice | null
  onValidate: (button: HTMLButtonElement) => void
  onPropose: (question: LeftoverQuestion, choice: LeftoverChoice) => void
}

/**
 * Le bouton du bas : il valide le point dû, puis propose la réponse au reste. Rien tant qu'il faut ranger, répondre à l'autre ou
 * attendre un virement du mois.
 */
function Bottom({ view, busy, leftoverChoice, shortfallChoice, onValidate, onPropose }: BottomProps) {
  const { review, question } = view
  if (receivedProposal(view) !== null) return null
  if (review.state === 'due') {
    if (review.to_sort_count > 0 || waitsForTransfers(review)) return null
    const choosing = needsShortfallChoice(review) && shortfallChoice === null
    // « Verser plus » est une proposition, sauf quand c'est déjà la décision en place : la redemander ne change rien.
    const standing = review.decision?.choice === 'pay_more' && (review.decision.proposal_state === 'open' || review.decision.proposal_state === 'accepted')
    const proposes = needsShortfallChoice(review) && shortfallChoice === 'pay_more' && !standing
    return (
      <Button variant={choosing ? 'blanc' : 'principal'} pause={choosing} busy={busy} onClick={(event) => onValidate(event.currentTarget)}>
        {choosing ? texts.bottom.choose(formatAmount(review.shortfall.amount_cents)) : proposes ? texts.bottom.propose : texts.bottom.noted}
      </Button>
    )
  }
  if (question?.state !== 'to_decide') return null
  return (
    <Button
      variant={leftoverChoice === null ? 'blanc' : 'principal'}
      pause={leftoverChoice === null}
      busy={busy}
      onClick={() => leftoverChoice && onPropose(question, leftoverChoice)}
    >
      {leftoverChoice === null ? texts.bottom.choose(formatAmount(question.amount.amount_cents)) : texts.bottom.propose}
    </Button>
  )
}
