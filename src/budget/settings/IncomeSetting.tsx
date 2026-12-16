import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fetchFreshSetup, putIncome, type Setup } from '../../api/ressources/budget-setup'
import { budgetSettings as texts } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { formatAmount } from '../amount'
import { parseIncome } from '../setup/typedAmount'
import { SettingRow } from './SettingRow'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useEditing } from './useEditing'
import { useSettingsWrite } from './useSettingsWrite'

interface IncomeSend {
  seatId: string
  cents: number
  planVersion: number
}

/**
 * La ligne Revenus (spec du monde Budget, § 12 et § 12.1) : les deux revenus, le sien d'abord, et seulement le sien à changer. Sur un
 * budget posé, le changer est une proposition à l'autre (l'API le décide) ; tant qu'une proposition attend, rien ne se change ici.
 * `waiting` : ce que la ligne dit alors, et `proposed` : le plan porte déjà le revenu proposé.
 */
export function IncomeSetting({ setup, waiting, proposed }: { setup: Setup; waiting: string | null; proposed: boolean }) {
  const queryClient = useQueryClient()
  const me = setup.places.find((place) => place.is_me)
  const { editing, opener, row, open, close } = useEditing(waiting === null)

  const write = useSettingsWrite<IncomeSend>({
    scope: 'budget-settings-income',
    write: ({ seatId, cents, planVersion }) => putIncome(seatId, cents, planVersion),
    landed: async ({ seatId, cents }) => (await fetchFreshSetup(queryClient)).places.find((place) => place.id === seatId)?.income?.amount_cents === cents,
    // Le `If-Match` d'un revenu noté sans réponse a déjà avancé : rejoué, il serait refusé. La relecture dit ce qu'il en est.
    replayable: false,
    onFinished: close,
  })
  // Un nouvel essai part à la version du plan relu, pas à celle du premier envoi.
  const send = (cents: number) => me && write.start({ seatId: me.id, cents, planVersion: setup.plan_version })

  const amounts = [...setup.places]
    .sort((a, b) => Number(b.is_me) - Number(a.is_me))
    .flatMap((place) => (place.income === null ? [] : [formatAmount(place.income.amount_cents)]))
  const saved = me?.income?.amount_cents ?? null
  const summary = amounts.length > 0 ? texts.incomes.perMonth(amounts) : undefined

  return (
    <SettingRow
      ref={row}
      name={texts.incomes.name}
      summary={summary !== undefined && proposed ? texts.proposed(summary) : summary}
      // Seul le sien se change : sans place à soi, la ligne dit seulement.
      disclosure={waiting === null && me ? { open: editing, onToggle: editing ? close : open, opener } : undefined}
      panel={<IncomeForm saved={saved} busy={write.busy} onSave={send} onCancel={close} />}
    >
      {waiting !== null && <p className="text-note">{waiting}</p>}
      <SettingsWriteLine write={write} onRetry={({ cents }) => send(cents)} />
    </SettingRow>
  )
}

function IncomeForm({ saved, busy, onSave, onCancel }: { saved: number | null; busy: boolean; onSave: (cents: number) => void; onCancel: () => void }) {
  const shown = saved === null ? '' : formatAmount(saved)
  const [typed, setTyped] = useState(shown)
  const [invalid, setInvalid] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    // Un revenu repris de l'ancienne appli peut avoir des centimes : laissé tel quel, il ne change pas, il n'est pas refusé.
    if (saved !== null && typed === shown) return onCancel()
    const cents = parseIncome(typed)
    setInvalid(cents === null)
    if (cents === null) return
    if (cents === saved) onCancel()
    else onSave(cents)
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2">
      <Field
        ref={field}
        label={texts.incomes.field}
        autoComplete="off"
        inputMode="decimal"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        erreur={invalid ? texts.incomes.invalid : undefined}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="petit" busy={busy}>
          {texts.incomes.confirm}
        </Button>
        <Button variant="blanc" size="petit" onClick={onCancel}>
          {texts.incomes.cancel}
        </Button>
      </div>
    </form>
  )
}
