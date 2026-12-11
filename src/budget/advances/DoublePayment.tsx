import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { patchDoublePayment, type OperationWithConflict } from '../../api/ressources/budget-advances'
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
 * s'était trompée (l'avance est annulée). L'API range et recalcule ; la liste et le budget se relisent.
 */
export function DoublePayment({ operation }: { operation: OperationWithConflict }) {
  const queryClient = useQueryClient()
  const [said, setSaid] = useState<Phrase | null>(null)
  const saidRef = useRef<HTMLSpanElement>(null)
  const answer = useWrite(
    `double-${operation.id}`,
    (choice: Answer, key) => patchDoublePayment(operation, choice, key),
    (_changed, choice) => {
      setSaid(choice === 'paid_twice' ? texts.doublePayment.kept : texts.doublePayment.cancelled)
      void queryClient.invalidateQueries({ queryKey: ['budget'] })
    },
  )
  useEffect(() => {
    if (said) saidRef.current?.focus()
  }, [said])

  const conflict = operation.double_payment
  if (!conflict && !said) return null
  return (
    <div className="mt-2.25 flex flex-col gap-1.5">
      {' '}
      {conflict && !said && (
        <>
          <p className="text-note">
            <StrongPhrase phrase={texts.doublePayment.question(conflict.charge_label, inSentence(conflict.charge_label), conflict.payer.is_me ? null : nameOf(conflict.payer))} />
          </p>{' '}
          <div className="flex flex-wrap gap-2">
            <Button variant="blanc" size="petit" busy={answer.busy} onClick={() => answer.start('paid_twice')}>
              {texts.doublePayment.paidTwice}
            </Button>{' '}
            <Button variant="blanc" size="petit" busy={answer.busy} onClick={() => answer.start('mistaken')}>
              {texts.doublePayment.mistaken}
            </Button>
          </div>
          <WriteLine name={`double-${operation.id}`} pending={answer.pending} failure={answer.failure} onRetry={answer.retry} onVerify={answer.retry} />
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
