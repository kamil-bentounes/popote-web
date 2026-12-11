import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import {
  patchRecurring,
  postBlockValidation,
  type AdvanceBlock,
  type BlockAction,
  type BlockResult,
  type BudgetBlock,
  type Person,
} from '../../api/ressources/budget-advances'
import { advances as texts } from '../../textes/budget-advances'
import type { Phrase } from '../../textes/budget'
import { Block } from '../../ui/Block'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { Coche } from '../../ui/icones'
import { formatAmount, formatNumber } from '../amount'
import { dayOfMonth, formatMonth, formatWeekday } from '../calendar'
import { WriteLine } from '../operations/WriteLine'
import { nameOf } from '../phrases'
import { StrongPhrase } from '../StrongPhrase'
import { inSentence } from '../words'
import { useWrite } from './useWrite'

/** Le prénom de l'autre, ou nul quand c'est moi : les phrases disent alors « toi ». */
const otherName = (person: Person) => (person.is_me ? null : nameOf(person))

/**
 * Le bloc d'une dépense en liquide ou d'une avance, dans la feuille de Popote (spec du monde Budget, § 9) : le récapitulatif de ce
 * qu'elle a compris, et rien n'est noté avant « Valider ». Chaque montant et chaque mois viennent du bloc ou de ce que l'API a fait :
 * le bloc n'additionne ni ne retranche rien. Une fois traité, il le dit dans une bulle, où va le focus. « Modifier » rend la main
 * à la feuille, qui reprend la saisie.
 */
export function MoneyBlock({ block, onModify }: { block: BudgetBlock; onModify: () => void }) {
  const queryClient = useQueryClient()
  const titleId = useId()
  const [result, setResult] = useState<BlockResult | null>(null)
  const said = useRef<HTMLSpanElement>(null)
  const validation = useWrite(
    `block-${block.id}`,
    (action: BlockAction, key) => postBlockValidation(block, action, key).then(({ result: outcome }) => outcome),
    (outcome) => {
      setResult(outcome)
      // Une dépense ou une avance notée change les postes, les virements, les avances : tout le budget se relira.
      if (outcome.status !== 'deja_passee') void queryClient.invalidateQueries({ queryKey: ['budget'] })
    },
  )
  useEffect(() => {
    if (result) said.current?.focus()
  }, [result])

  const payer = otherName(block.payer)
  const reimbursable = block.genre === 'avance' && block.payer.is_me
  return (
    <div className="flex flex-col gap-2.25">
      <Block as="article" aria-labelledby={titleId} className="px-3.5 py-3">
        <p id={titleId} className="font-extrabold">
          {block.genre === 'depense' ? texts.block.understood : texts.block.charges(block.lines.length, payer)}
        </p>
        <ul className="mt-1">
          {block.genre === 'depense' ? (
            <>
              <Line label={texts.block.expenseLine(block.post, block.place)} value={formatAmount(block.amount.amount_cents)} />
              <Line label={texts.block.paidBy(block.cash, payer)} value={formatWeekday(block.incurred_on)} />
            </>
          ) : (
            block.lines.map((line, index) => <Line key={index} label={line.label} value={formatAmount(line.amount.amount_cents)} />)
          )}
        </ul>
        <p className="mt-0.5 flex items-baseline justify-between gap-2 border-t-[2.5px] border-filet pt-2.25 text-note">
          <span>{texts.block.owes(payer)}</span>
          <strong className="titre text-champ font-semibold whitespace-nowrap">{formatAmount(block.owed.amount_cents)}</strong>
        </p>
        {block.genre === 'avance' && block.payer.is_me && <Deduction block={block} />}
        {result?.status === 'noted' && block.genre === 'depense' && (
          <p className="mt-2 text-note">
            <StrongPhrase phrase={texts.outcome.owedDeducted(formatAmount(result.owed.amount_cents), formatMonth(result.deduct_month))} />
          </p>
        )}
        {result === null && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button size="petit" busy={validation.busy} onClick={() => validation.start('valider')}>
              {texts.block.validate}
            </Button>
            {reimbursable ? (
              <Button variant="blanc" size="petit" busy={validation.busy} onClick={() => validation.start('rembourser')}>
                {texts.block.reimburse}
              </Button>
            ) : (
              <Button variant="blanc" size="petit" pause={validation.busy} onClick={onModify}>
                {texts.block.modify}
              </Button>
            )}
          </div>
        )}
        <WriteLine name={block.id} pending={validation.pending} failure={validation.failure} onRetry={validation.retry} onVerify={validation.retry} />
      </Block>
      {/* Toujours posée, pour que la phrase s'annonce en arrivant ; le focus y va. */}
      <output className="block">
        {result && (
          <span ref={said} tabIndex={-1} className="bulle block text-texte">
            <StrongPhrase phrase={outcomePhrase(result)} />
          </span>
        )}
      </output>
      {result?.status === 'noted' && block.genre === 'avance' && block.payer.is_me && <RepeatQuestion advance={result.advance} />}
    </div>
  )
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex items-center gap-3 border-t-[2.5px] border-filet py-1.75 text-note first:border-t-0">
      <span aria-hidden="true" className="grid size-8.5 shrink-0 place-items-center rounded-tampon border-[3px] border-encre bg-menthe-pale">
        <Coche className="size-4.5" />
      </span>
      <span className="min-w-0 flex-auto">{label}</span>
      <span className="titre text-champ font-semibold whitespace-nowrap">{value}</span>
    </li>
  )
}

/** « Je les retire de ton virement de décembre : **588,60 €** au lieu de 691 €. » : le virement d'avant et d'après viennent du bloc. */
function Deduction({ block }: { block: AdvanceBlock }) {
  return (
    <p className="mt-2 text-note">
      <StrongPhrase
        phrase={texts.block.deduct(
          block.lines.length,
          formatMonth(block.deduct_month),
          formatAmount(block.transfer_after.amount_cents),
          formatAmount(block.transfer_before.amount_cents),
        )}
      />
      {block.carried && ` ${texts.block.carried(formatAmount(block.carried.amount.amount_cents), formatMonth(block.carried.month))}`}
    </p>
  )
}

function outcomePhrase(result: BlockResult): Phrase {
  switch (result.status) {
    case 'noted': {
      if (result.post) return texts.outcome.noted(result.post.label, formatAmount(result.post.spent.amount_cents), formatNumber(result.post.planned.amount_cents))
      const month = formatMonth(result.deduct_month)
      const amount = formatAmount(result.transfer_after.amount_cents)
      return result.carried
        ? texts.outcome.countedCarried(month, amount, formatAmount(result.carried.amount.amount_cents), formatMonth(result.carried.month))
        : texts.outcome.counted(month, amount)
    }
    case 'pending_confirmation':
      return texts.outcome.pendingConfirmation(nameOf(result.payer))
    case 'deja_passee':
      return texts.outcome.alreadyPassed(result.line, inSentence(result.line), dayOfMonth(result.op_date))
    case 'reimburse':
      return texts.outcome.reimburse(formatAmount(result.owed.amount_cents))
  }
}

/** « Tant que ces prélèvements partent de ton compte, **je le refais chaque mois ?** » : seul « Oui » écrit quelque chose. */
function RepeatQuestion({ advance }: { advance: { id: string; version: number } }) {
  const [answer, setAnswer] = useState<Phrase | null>(null)
  const said = useRef<HTMLSpanElement>(null)
  const recurring = useWrite(
    `recurring-${advance.id}`,
    (input: typeof advance, key) => patchRecurring(input, true, key),
    () => setAnswer(texts.repeat.every),
  )
  useEffect(() => {
    if (answer) said.current?.focus()
  }, [answer])
  return (
    <>
      <Bubble className="text-texte">
        <StrongPhrase phrase={texts.repeat.question} />
      </Bubble>
      {answer === null && (
        <div className="flex flex-wrap gap-2">
          <Button size="petit" busy={recurring.busy} onClick={() => recurring.start(advance)}>
            {texts.repeat.yes}
          </Button>
          <Button variant="blanc" size="petit" pause={recurring.busy} onClick={() => setAnswer(texts.repeat.justOnce)}>
            {texts.repeat.once}
          </Button>
        </div>
      )}
      <WriteLine name={`recurring-${advance.id}`} pending={recurring.pending} failure={recurring.failure} onRetry={recurring.retry} onVerify={recurring.retry} />
      <output className="block">
        {answer && (
          <span ref={said} tabIndex={-1} className="bulle block text-texte">
            <StrongPhrase phrase={answer} />
          </span>
        )}
      </output>
    </>
  )
}
