import { Link, Navigate } from '@tanstack/react-router'
import { useId, useRef, useState } from 'react'
import { isNoReview, useReview, type LeftoverChoice, type MonthReview, type ReviewPost, type ShortfallChoice } from '../../api/ressources/budget-point'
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
import { formatMonth, formatReadAt, parisDayOfMonth } from '../calendar'
import { WriteLine } from '../operations/WriteLine'
import { StrongPhrase } from '../StrongPhrase'
import { useAnswer } from '../useAnswer'
import { bubblePhrase, isOpen, leftoverPhrase, myProposal, receivedProposal, shortfallPhrase } from './phrases'
import { useDecision } from './useDecision'

/**
 * « Le point du mois » (spec du monde Budget, § 10) : le mois clos, ses postes et leurs écarts, le coussin, puis le reste (trois
 * réponses) ou le manque (deux choix), et le bouton du bas qui valide le point. Une réponse au reste, ou « Verser plus », est une
 * proposition que l'autre accepte. L'écran ne calcule rien : chaque montant, chaque part et chaque mois viennent de l'API.
 */
export function PointScreen() {
  const { data: review, error } = useReview()
  const bubbleRef = useRef<HTMLParagraphElement>(null)
  const bubbleId = useId()
  const bottomRef = useRef<HTMLButtonElement>(null)
  const [leftoverChoice, setLeftoverChoice] = useState<LeftoverChoice | null>(null)
  const [always, setAlways] = useState(false)
  const [shortfallChoice, setShortfallChoice] = useState<ShortfallChoice | null>(null)
  const [confetti, setConfetti] = useState({ count: 0, origin: { x: 0, y: 0 } })

  const focusBubble = () => bubbleRef.current?.focus()
  const decision = useDecision((after) => {
    setLeftoverChoice(null)
    setShortfallChoice(null)
    if (after.state === 'done' && !isOpen(after)) {
      const button = bottomRef.current
      setConfetti(({ count }) => ({
        count: count + 1,
        origin: { x: button ? button.offsetLeft + button.offsetWidth / 2 : 0, y: button?.offsetTop ?? 0 },
      }))
    }
    focusBubble()
  })
  const answer = useAnswer(focusBubble)

  if (error && isNoReview(error) && review === undefined) return <Navigate to="/budget" replace />
  const month = review ? formatMonth(review.month) : null
  const failure = answer.failure ?? decision.failure

  return (
    <Screen className="relative min-h-dvh overflow-hidden">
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
        <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{month === null ? texts.headingLoading : texts.heading(month)}</h1>
      </header>
      <div className="relative z-10 flex min-h-30 items-center gap-2 px-4 pt-2">
        <Pot etat="repos" className="size-24 shrink-0" />
        <Bubble ref={bubbleRef} id={bubbleId} tabIndex={-1} announce className="min-w-0 flex-auto text-texte">
          {review === undefined ? texts.loading : <StrongPhrase phrase={bubblePhrase(review)} />}
        </Bubble>
      </div>
      <div className="relative z-10 flex flex-col gap-2.75 px-4 pt-3 pb-6">
        {review === undefined ? (
          <div aria-hidden="true" className="squelette h-64" />
        ) : (
          <>
            <Enter rang={0}>
              <Posts review={review} />
            </Enter>
            {review.figures_read_at !== null && (
              <p className="text-pastille texte-doux">{texts.readOn(parisDayOfMonth(review.figures_read_at), formatReadAt(review.figures_read_at, review.today).time)}</p>
            )}
            <Enter rang={1}>
              <Decide
                review={review}
                bubbleId={bubbleId}
                leftoverChoice={leftoverChoice}
                onLeftover={setLeftoverChoice}
                always={always}
                onAlways={setAlways}
                shortfallChoice={shortfallChoice}
                onShortfall={setShortfallChoice}
                answer={answer}
              />
            </Enter>
            <WriteLine
              name="point"
              pending={decision.pending || answer.pending}
              failure={failure?.status}
              onRetry={() => (answer.failure ? answer.retry() : decision.retry())}
              onVerify={() => (answer.failure ? answer.verify() : decision.verify())}
            />
            <Bottom
              review={review}
              buttonRef={bottomRef}
              busy={decision.busy}
              leftoverChoice={leftoverChoice}
              shortfallChoice={shortfallChoice}
              onDecide={() => {
                if (review.leftover?.state === 'to_decide' && leftoverChoice) decision.decide(review, { leftover: { choice: leftoverChoice, always } })
                else if (review.shortfall?.state === 'to_decide' && shortfallChoice) decision.decide(review, { shortfall: shortfallChoice })
                else decision.decide(review, {})
              }}
            />
          </>
        )}
        {/* Le jet part du bouton : son origine se mesure dans cette colonne, le parent positionné du calque. */}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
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

function PostRow({ label, figures, gap }: { label: string; figures: string; gap: number }) {
  return (
    <li className="flex items-center gap-2 border-t-[2.5px] border-filet py-2 first:border-t-0">
      <span className="mr-auto min-w-0">{label}</span> <span className="titre whitespace-nowrap">{figures}</span> <Gap cents={gap} />
    </li>
  )
}

function Posts({ review }: { review: MonthReview }) {
  const month = formatMonth(review.month)
  const figures = (post: ReviewPost) => budgetTexts.posts.spentOfPlanned(formatNumber(post.spent.amount_cents), formatAmount(post.planned.amount_cents))
  return (
    <Block className="px-3.5 py-1 text-effet">
      <ul aria-label={texts.postsHeading(month)}>
        {review.posts.map((post) => (
          <PostRow key={post.charge_id} label={post.label} figures={figures(post)} gap={post.gap.amount_cents} />
        ))}
        <PostRow label={texts.fixed} figures={formatAmount(review.fixed.amount.amount_cents)} gap={review.fixed.gap.amount_cents} />
      </ul>
      <p className="border-t-[2.5px] border-filet py-2 text-note">{texts.cushion(formatAmount(review.cushion.amount_cents))}</p>
    </Block>
  )
}

interface DecideProps {
  review: MonthReview
  bubbleId: string
  leftoverChoice: LeftoverChoice | null
  onLeftover: (choice: LeftoverChoice) => void
  always: boolean
  onAlways: (always: boolean) => void
  shortfallChoice: ShortfallChoice | null
  onShortfall: (choice: ShortfallChoice) => void
  answer: ReturnType<typeof useAnswer>
}

/** Ce qui se décide : le renvoi vers les opérations à ranger, la proposition de l'autre, ou la question du reste ou du manque. */
function Decide({ review, bubbleId, leftoverChoice, onLeftover, always, onAlways, shortfallChoice, onShortfall, answer }: DecideProps) {
  const { leftover, shortfall } = review
  const received = receivedProposal(review)
  const toDecide = leftover && (leftover.state === 'to_decide' || leftover.state === 'proposed') && (
    <p className="pastille self-start bg-jaune-pale px-3 py-1 text-note font-extrabold">{texts.toDecide(formatAmount(leftover.amount.amount_cents))}</p>
  )
  if (review.to_sort > 0) {
    return (
      <div className="flex flex-col gap-2.75">
        {toDecide}
        <Block className="px-3.5 py-3 text-effet">
          <p>
            <StrongPhrase phrase={texts.toSortFirst(review.to_sort)} />{' '}
            <Link to="/budget/operations" className="lien font-extrabold">
              {texts.see}
            </Link>
          </p>
        </Block>
      </div>
    )
  }
  if (received) {
    return (
      <div className="flex flex-col gap-2.75">
        {toDecide}
        <div className="grid grid-cols-2 gap-2">
          <Button busy={answer.busy} onClick={() => answer.answer(received.id, 'accept')}>
            {texts.answer.accept}
          </Button>
          <Button variant="blanc" busy={answer.busy} onClick={() => answer.answer(received.id, 'refuse')}>
            {texts.answer.refuse}
          </Button>
        </div>
      </div>
    )
  }
  if (myProposal(review)) return toDecide || null
  if (leftover?.state === 'to_decide') {
    return (
      <div className="flex flex-col gap-2.75">
        {toDecide}
        <Question
          heading={texts.leftover.question(formatAmount(leftover.amount.amount_cents))}
          choices={[
            ['take', texts.leftover.take],
            ['cushion', texts.leftover.cushion],
            ['deduct', texts.leftover.deduct],
          ]}
          chosen={leftoverChoice}
          onChoose={onLeftover}
          said={leftoverChoice && <StrongPhrase phrase={leftoverPhrase(review, leftoverChoice)} />}
        >
          <label className="flex min-h-11 items-center gap-2.5 self-start text-effet">
            <input type="checkbox" className="size-5 accent-encre" checked={always} onChange={(event) => onAlways(event.target.checked)} />
            {texts.leftover.always}
          </label>
        </Question>
      </div>
    )
  }
  if (shortfall?.state === 'to_decide') {
    const choices: [ShortfallChoice, string][] = [['pay_more', texts.shortfall.payMore]]
    if (shortfall.cushion_covers) choices.push(['cover_from_cushion', texts.shortfall.cover])
    return (
      <Question
        labelledBy={bubbleId}
        choices={choices}
        chosen={shortfallChoice}
        onChoose={onShortfall}
        said={shortfallChoice && <StrongPhrase phrase={shortfallPhrase(review, shortfallChoice)} />}
      />
    )
  }
  return null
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

function Bottom({
  review,
  buttonRef,
  busy,
  leftoverChoice,
  shortfallChoice,
  onDecide,
}: {
  review: MonthReview
  buttonRef: React.Ref<HTMLButtonElement>
  busy: boolean
  leftoverChoice: LeftoverChoice | null
  shortfallChoice: ShortfallChoice | null
  onDecide: () => void
}) {
  if (review.to_sort > 0 || receivedProposal(review) || myProposal(review)) return null
  const { leftover, shortfall } = review
  let label: string
  let ready = true
  if (leftover?.state === 'to_decide') {
    ready = leftoverChoice !== null
    label = ready ? texts.bottom.propose : texts.bottom.choose(formatAmount(leftover.amount.amount_cents))
  } else if (shortfall?.state === 'to_decide') {
    ready = shortfallChoice !== null
    label =
      shortfallChoice === null ? texts.bottom.choose(formatAmount(shortfall.amount.amount_cents)) : shortfallChoice === 'pay_more' ? texts.bottom.propose : texts.bottom.noted
  } else if (review.state === 'due') label = texts.bottom.noted
  else return null
  return (
    <Button ref={buttonRef} variant={ready ? 'principal' : 'blanc'} pause={!ready} busy={busy} onClick={onDecide}>
      {label}
    </Button>
  )
}
