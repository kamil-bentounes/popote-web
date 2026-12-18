import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { postCancellation, type AdvanceEntry } from '../../api/ressources/budget-advances'
import { advances as texts } from '../../textes/budget-advances'
import { Button } from '../../ui/Button'
import { formatAmount } from '../amount'
import { formatOperationDay } from '../calendar'
import { WriteLine } from '../operations/WriteLine'
import { nameOf } from '../phrases'
import { StrongPhrase } from '../StrongPhrase'
import { useWrite } from './useWrite'

/**
 * Une dépense à la main ou une avance du mois, dans « Les dernières opérations » (spec du monde Budget, § 9) : elle s'annule tant
 * que le point du mois n'est pas validé (`can_cancel`, dit par l'API). L'annulation se confirme ; l'API remet le poste et recalcule
 * le virement suivant, et l'état du budget se relit. `month` : le mois du budget ; une ligne d'un autre mois dit le sien.
 */
export function AdvanceLine({ entry, month, onCancelled }: { entry: AdvanceEntry; month: string; onCancelled: () => void }) {
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const cancel = useWrite(
    `cancel-${entry.id}`,
    (id: string, key) => postCancellation(id, key),
    () => {
      onCancelled()
      void queryClient.invalidateQueries({ queryKey: ['budget'] })
    },
  )
  const close = () => {
    setAsking(false)
    opener.current?.focus()
  }
  const who = entry.payer.is_me ? null : nameOf(entry.payer)
  const amount = formatAmount(entry.amount.amount_cents)
  const day = formatOperationDay(entry.incurred_on, null, month)
  return (
    <li className="border-t-[2.5px] border-filet py-2.25 first:border-t-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-pastille font-extrabold tracking-wide texte-doux">
          {entry.kind === 'expense' ? texts.cancel.expense : texts.cancel.advance}
        </span>{' '}
        <span className="titre shrink-0 text-champ font-semibold">{amount}</span>
      </div>{' '}
      <div className="mt-1.25 flex flex-wrap items-center gap-1.5">
        <span className="mr-auto text-pastille texte-doux">
          {day} · {entry.label}, {texts.cancel.byWho(who)}
          {entry.state === 'pending_confirmation' && `, ${texts.cancel.toConfirm}`}
        </span>{' '}
        {entry.can_cancel && (
          <Button
            ref={opener}
            variant="blanc"
            size="petit"
            aria-label={texts.cancel.openFor(entry.label, amount, day)}
            aria-expanded={asking}
            pause={cancel.busy}
            onClick={() => setAsking(!asking)}
          >
            {texts.cancel.open}
          </Button>
        )}
      </div>
      {asking && (
        <div className="mt-2.25 flex flex-col gap-1.5">
          <p className="text-note">
            <StrongPhrase phrase={texts.cancel.question} />
          </p>{' '}
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" size="petit" busy={cancel.busy} onClick={() => cancel.start(entry.id)}>
              {texts.cancel.yes}
            </Button>{' '}
            <Button variant="blanc" size="petit" pause={cancel.busy} onClick={close}>
              {texts.cancel.no}
            </Button>
          </div>
        </div>
      )}
      <WriteLine name={`cancel-${entry.id}`} pending={cancel.pending} failure={cancel.failure} onRetry={cancel.retry} onVerify={cancel.retry} />
    </li>
  )
}
