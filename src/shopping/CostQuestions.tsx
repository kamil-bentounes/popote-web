import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ErreurApi, type SessionToChoose } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { budgetOptions, type BudgetState } from '../api/ressources/budget'
import { cookingStateOptions, type CookingState } from '../api/ressources/cooking'
import {
  costCandidatesOptions,
  costOptions,
  linkCost,
  refuseCost,
  type CostCandidate,
  type SessionCost,
} from '../api/ressources/cooking-cost'
import { optionsEcriture } from '../api/reprises'
import { formatAmount, formatNumber } from '../budget/amount'
import { StrongPhrase } from '../budget/StrongPhrase'
import { cost as texts } from '../textes/cost'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { formatWeekdayIn, offsetFrom } from '../week/days'

const MAX_QUESTIONS = 3
// Le poste que la réponse cite : l'état du Budget ne désigne ses postes que par leur nom.
const GROCERIES_POST = 'Courses'

/** Un achat proposé, et les sessions qui le proposent, dans l'ordre du monde : la première est celle à qui le demander. */
interface Question {
  candidate: CostCandidate
  sessions: readonly string[]
}

function dayWord(today: string, day: string) {
  switch (offsetFrom(today, day)) {
    case 0:
      return texts.today
    case -1:
      return texts.yesterday
    case 1:
      return texts.tomorrow
    default:
      return formatWeekdayIn(today, day)
  }
}

/** Les sessions lancées : celles au menu n'ont pas encore de courses, rien à leur demander. */
const launchedSessions = (state: CookingState) => state.sessions.filter((each) => each.state !== 'menu').map((each) => each.id)

const newestFirst = (one: Question, other: Question) => other.candidate.day.localeCompare(one.candidate.day)

/**
 * « C'était ces courses ? » (spec du monde Cuisiner, § 13) : les achats « Courses » de la banque que les sessions lancées proposent,
 * chacun une fois, trois au plus. Une question répondue reste là avec sa réponse, même quand l'achat quitte les propositions. Rien ne
 * s'affiche tant que la banque ne propose rien, ni sans le jour du Budget, qui dit « hier ».
 */
export function CostQuestions() {
  const sessions = useQuery({ ...cookingStateOptions, select: launchedSessions }).data ?? []
  const offered = useQueries({
    queries: sessions.map((id) => costCandidatesOptions(id)),
    combine: (results) => results.map((result, index) => ({ session: sessions[index]!, items: result.data?.items ?? [] })),
  })
  const [answered, setAnswered] = useState<ReadonlyMap<string, Question>>(new Map())

  const asked = new Map<string, Question>()
  for (const { session, items } of offered) {
    for (const candidate of items) {
      const known = asked.get(candidate.operation_id)
      asked.set(candidate.operation_id, { candidate, sessions: [...(known?.sessions ?? []), session] })
    }
  }
  // La liste s'ouvre souvent et la banque propose rarement : le Budget n'est lu que s'il y a une question à poser.
  const budget = useQuery({ ...budgetOptions, enabled: asked.size > 0 || answered.size > 0 }).data
  const open = [...asked.values()].filter(({ candidate }) => !answered.has(candidate.operation_id))
  const shown = [...answered.values(), ...open.sort(newestFirst).slice(0, MAX_QUESTIONS)].sort(newestFirst)
  if (budget === undefined || shown.length === 0) return null

  const keep = (question: Question) => setAnswered((before) => new Map(before).set(question.candidate.operation_id, question))
  return (
    <ul aria-label={texts.label} className="flex flex-col gap-3">
      {shown.map((question) => (
        <CostQuestion key={question.candidate.operation_id} question={question} budget={budget} onAnswered={keep} />
      ))}
    </ul>
  )
}

type Answer = { kind: 'linked'; cost: SessionCost } | { kind: 'refused' | 'alreadyLinked' | 'gone' }

const answerOf = (error: Error): Answer | undefined => {
  if (!(error instanceof ErreurApi)) return undefined
  if (error.code === 'operation_deja_rattachee') return { kind: 'alreadyLinked' }
  if (error.code === 'operation_introuvable' || error.code === 'session_etat_incompatible') return { kind: 'gone' }
  return undefined
}

const toChooseFrom = (error: Error): readonly SessionToChoose[] | undefined =>
  error instanceof ErreurApi && error.code === 'session_a_preciser' && (error.sessionsToChoose?.length ?? 0) > 0
    ? error.sessionsToChoose
    : undefined

function answerText(answer: Answer, budget: BudgetState) {
  switch (answer.kind) {
    case 'linked': {
      const post = budget.posts.find(({ label }) => label === GROCERIES_POST)
      const perPart = answer.cost.cents_per_part === null ? null : formatAmount(answer.cost.cents_per_part)
      const written =
        post === undefined
          ? null
          : { label: post.label, spent: formatAmount(post.spent.amount_cents), planned: formatNumber(post.planned.amount_cents) }
      return <StrongPhrase phrase={texts.perPart(perPart, answer.cost.approximate, written)} />
    }
    case 'refused':
      return texts.refused
    case 'alreadyLinked':
      return texts.alreadyLinked
    case 'gone':
      return texts.gone
  }
}

/** Les mots des sessions à choisir ; deux du même jour se numérotent, dans l'ordre de l'API. */
function sessionChoices(today: string, sessions: readonly SessionToChoose[]) {
  const words = sessions.map(({ day }) => dayWord(today, day))
  return sessions.map(({ id }, index) => {
    const word = words[index]!
    const twins = words.filter((each) => each === word).length > 1
    return { id, word, label: texts.forSession(word, twins ? words.slice(0, index + 1).filter((each) => each === word).length : null) }
  })
}

/**
 * Une question : « Oui » rattache l'achat à la session qui le propose ; si d'autres couraient le même jour, l'API demande laquelle.
 * « Non » le retire de chacune des sessions qui le proposaient. La réponse prend la place des boutons et reçoit le focus.
 */
function CostQuestion({
  question,
  budget,
  onAnswered,
}: {
  question: Question
  budget: BudgetState
  onAnswered: (question: Question) => void
}) {
  const { candidate, sessions } = question
  const asker = sessions[0]!
  const queryClient = useQueryClient()
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [choosing, setChoosing] = useState<readonly SessionToChoose[] | null>(null)
  const said = useRef<HTMLParagraphElement>(null)
  const firstChoice = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (answer !== null) said.current?.focus()
  }, [answer])
  useEffect(() => {
    if (choosing !== null) firstChoice.current?.focus()
  }, [choosing])

  const settle = (settled: Answer, touched: readonly string[]) => {
    setAnswer(settled)
    onAnswered(question)
    for (const session of new Set(touched)) void queryClient.invalidateQueries({ queryKey: costOptions(session).queryKey })
  }
  const settleError = (error: Error) => {
    const settled = answerOf(error)
    if (settled !== undefined) settle(settled, sessions)
  }

  const link = useMutation({
    ...optionsEcriture(({ cle, session }: { cle: CleIdempotence; session: string | null }) =>
      linkCost(asker, candidate.operation_id, session, cle),
    ),
    onSuccess: (linked) => settle({ kind: 'linked', cost: linked.cost }, [...sessions, linked.session_id]),
    onError: (error) => {
      const sessionsToChoose = toChooseFrom(error)
      if (sessionsToChoose === undefined) settleError(error)
      else setChoosing(sessionsToChoose)
    },
  })
  // Une clé par session : chaque refus est une écriture à part, rejouée avec la sienne.
  const refuse = useMutation({
    ...optionsEcriture(({ cle, others }: { cle: CleIdempotence; others: readonly CleIdempotence[] }) => {
      const keys = [cle, ...others]
      return Promise.all(sessions.map((session, index) => refuseCost(session, candidate.operation_id, keys[index]!)))
    }),
    onSuccess: () => settle({ kind: 'refused' }, sessions),
    onError: settleError,
  })

  const busy = link.isPending || refuse.isPending
  const failed = [link, refuse].some(({ error }) => error !== null && answerOf(error) === undefined && toChooseFrom(error) === undefined)
  const choices = choosing === null ? [] : sessionChoices(budget.today, choosing)

  return (
    <li>
      <Block className="flex flex-col gap-3 px-5 py-4 text-left text-texte">
        {answer !== null ? (
          <p ref={said} tabIndex={-1}>
            {answerText(answer, budget)}
          </p>
        ) : (
          <>
            <p>
              <StrongPhrase phrase={texts.question(formatAmount(candidate.amount_cents), dayWord(budget.today, candidate.day))} />
            </p>
            {choosing === null ? (
              <div className="flex flex-wrap gap-2">
                <Button size="petit" variant="blanc" busy={busy} onClick={() => link.mutate({ cle: nouvelleCle(), session: null })}>
                  {texts.yes}
                </Button>
                <Button
                  size="petit"
                  variant="blanc"
                  busy={busy}
                  onClick={() => refuse.mutate({ cle: nouvelleCle(), others: sessions.slice(1).map(() => nouvelleCle()) })}
                >
                  {texts.no}
                </Button>
              </div>
            ) : (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2">{texts.whichSession(choices.map(({ word }) => word))}</legend>
                <div className="flex flex-wrap gap-2">
                  {choices.map(({ id, label }, index) => (
                    <Button
                      key={id}
                      ref={index === 0 ? firstChoice : undefined}
                      size="petit"
                      variant="blanc"
                      busy={busy}
                      onClick={() => link.mutate({ cle: nouvelleCle(), session: id })}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        )}
        <output className="block empty:hidden">{failed && answer === null ? texts.failed : null}</output>
      </Block>
    </li>
  )
}
