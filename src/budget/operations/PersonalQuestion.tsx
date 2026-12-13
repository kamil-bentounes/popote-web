import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { Operation } from '../../api/ressources/budget-operations'
import { postHouseholdAnswer, postTransferLinkAnswer, type AdvanceDraft, type Answer } from '../../api/ressources/budget-personal'
import { setupOptions } from '../../api/ressources/budget-setup'
import { operations } from '../../textes/budget-operations'
import { Button } from '../../ui/Button'
import { useWrite } from '../advances/useWrite'
import { formatAmount } from '../amount'
import { StrongPhrase } from '../StrongPhrase'
import type { PersonalQuestionKind } from './labels'
import { WriteLine } from './WriteLine'

/**
 * « C'était pour le foyer ? » (§ 8.1) et « C'est ton virement vers le compte joint ? » (§ 7), sous l'opération. Une réponse qui
 * range l'opération fait relire le budget et rend le focus à son étiquette. « Oui, pour le foyer » n'écrit rien : l'API rend le
 * brouillon de l'avance, que l'écran récapitule.
 */
export function PersonalQuestion({ operation, question, labelRef }: { operation: Operation; question: PersonalQuestionKind; labelRef: RefObject<HTMLButtonElement | null> }) {
  const queryClient = useQueryClient()
  const id = useId()
  const [draft, setDraft] = useState<AdvanceDraft | null>(null)
  const draftRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (draft) draftRef.current?.focus()
  }, [draft])

  const sorted = () => {
    // L'opération rangée change sa liste, et « oui, c'est lui » annonce le virement du mois : tout le budget se relit.
    void queryClient.invalidateQueries({ queryKey: ['budget'] })
    labelRef.current?.focus()
  }
  const answer = useWrite(
    `${question}-${operation.id}`,
    (choice: Answer, key) =>
      question === 'for_household' ? postHouseholdAnswer(operation.id, choice, key) : postTransferLinkAnswer(operation.id, choice, key).then(() => null),
    (advanceDraft) => (advanceDraft ? setDraft(advanceDraft) : sorted()),
  )

  const amount = formatAmount(Math.abs(operation.amount.amount_cents))
  const texts = question === 'for_household' ? operations.forHousehold : operations.transferToJoint
  if (draft) return <Draft draft={draft} ref={draftRef} />
  return (
    <fieldset aria-labelledby={`${id}-ask`} className="mt-2.25 flex min-w-0 flex-col gap-1.5">
      <p id={`${id}-ask`} className="text-note">
        <StrongPhrase phrase={texts.ask(amount)} />
      </p>{' '}
      <div className="flex flex-wrap gap-2">
        <Button variant="blanc" size="petit" busy={answer.busy} pause={answer.pending} onClick={() => answer.start('yes')}>
          {texts.yes}
        </Button>{' '}
        <Button variant="blanc" size="petit" busy={answer.busy} pause={answer.pending} onClick={() => answer.start('no')}>
          {texts.no}
        </Button>
      </div>
      <WriteLine name={`${question}-${operation.id}`} pending={answer.pending} failure={answer.failure} onRetry={answer.retry} onVerify={answer.retry} />
    </fieldset>
  )
}

function Draft({ draft, ref }: { draft: AdvanceDraft; ref: RefObject<HTMLParagraphElement | null> }) {
  const { data: setup } = useQuery(setupOptions)
  const charge = draft.charge_id === null ? null : (setup?.charges.find((one) => one.id === draft.charge_id)?.label ?? null)
  return (
    <p ref={ref} tabIndex={-1} className="mt-2.25 text-note">
      <StrongPhrase phrase={operations.forHousehold.draft(charge, formatAmount(draft.amount.amount_cents))} />
    </p>
  )
}
