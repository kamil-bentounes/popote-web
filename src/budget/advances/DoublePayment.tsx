import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { budgetOptions } from '../../api/ressources/budget'
import { patchDoublePayment, type DoublePayment as Question } from '../../api/ressources/budget-advances'
import type { Operation } from '../../api/ressources/budget-operations'
import type { Phrase } from '../../textes/budget'
import { advances as texts } from '../../textes/budget-advances'
import { Button } from '../../ui/Button'
import { WriteLine } from '../operations/WriteLine'
import { nameOf } from '../phrases'
import { StrongPhrase } from '../StrongPhrase'
import { inSentence } from '../words'
import { useWrite } from './useWrite'

type Answer = 'paid_twice' | 'mistaken'

/**
 * « Payée deux fois ? » (spec du monde Budget, § 9) : une charge avancée qui passe ensuite sur le compte joint. Les deux paiements
 * sont vrais et restent ; la personne dit si c'était bien deux fois (l'avance reste, l'opération est rangée sur la charge) ou si elle
 * s'était trompée (l'avance est annulée). L'API range et recalcule ; la liste et le budget se relisent. La question vient de l'état du
 * budget (B1, `double_payments`) ; l'autre membre la lit sans y répondre (`can_answer`).
 */
export function DoublePayment({ operation }: { operation: Pick<Operation, 'id'> }) {
  const queryClient = useQueryClient()
  const { data: conflict } = useQuery({ ...budgetOptions, select: (state) => state.double_payments.find((question) => question.operation_id === operation.id) })
  const [said, setSaid] = useState<Phrase | null>(null)
  const saidRef = useRef<HTMLSpanElement>(null)
  const answer = useWrite(
    `double-${operation.id}`,
    (input: { question: Question; choice: Answer }, key) => patchDoublePayment(input.question, input.choice, key),
    (_changed, { choice }) => {
      setSaid(choice === 'paid_twice' ? texts.doublePayment.kept : texts.doublePayment.cancelled)
      void queryClient.invalidateQueries({ queryKey: ['budget'] })
    },
  )
  useEffect(() => {
    if (said) saidRef.current?.focus()
  }, [said])

  if (!conflict && !said) return null
  return (
    <div className="mt-2.25 flex flex-col gap-1.5">
      {' '}
      {conflict && !said && (
        <>
          <p className="text-note">
            <StrongPhrase phrase={texts.doublePayment.question(conflict.label, inSentence(conflict.label), conflict.payer.is_me ? null : nameOf(conflict.payer))} />
          </p>
          {conflict.can_answer && (
            <>
              {' '}
              <div className="flex flex-wrap gap-2">
                <Button variant="blanc" size="petit" busy={answer.busy} onClick={() => answer.start({ question: conflict, choice: 'paid_twice' })}>
                  {texts.doublePayment.paidTwice}
                </Button>{' '}
                <Button variant="blanc" size="petit" busy={answer.busy} onClick={() => answer.start({ question: conflict, choice: 'mistaken' })}>
                  {texts.doublePayment.mistaken}
                </Button>
              </div>
              <WriteLine name={`double-${operation.id}`} pending={answer.pending} failure={answer.failure} onRetry={answer.retry} onVerify={answer.retry} />
            </>
          )}
        </>
      )}
      <output className="block text-note">
        {said && (
          <span ref={saidRef} tabIndex={-1} className="block">
            <StrongPhrase phrase={said} />
          </span>
        )}
      </output>
    </div>
  )
}
