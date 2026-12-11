import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fetchFreshSetup, putIncome, type Setup } from '../../api/ressources/budget-setup'
import { budgetSettings as texts } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { formatAmount } from '../amount'
import { parseIncome } from '../setup/typedAmount'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useSettingsWrite } from './useSettingsWrite'

interface IncomeSend {
  seatId: string
  cents: number
  planVersion: number
}

/**
 * La ligne Revenus (spec du monde Budget, § 12 et § 12.1) : les deux revenus, le sien d'abord, et seulement le sien à changer. Sur un
 * budget posé, le changer est une proposition à l'autre (l'API le décide) ; tant qu'une proposition attend, rien ne se change ici.
 * `waiting` : ce que la ligne dit alors.
 */
export function IncomeSetting({ setup, waiting }: { setup: Setup; waiting: string | null }) {
  const queryClient = useQueryClient()
  const me = setup.places.find((place) => place.is_me)
  const [editing, setEditing] = useState(false)
  const changeButton = useRef<HTMLButtonElement>(null)
  // Le champ refermé ici rend le focus à « Changer le mien », qui l'a ouvert.
  const focusBack = useRef(false)
  const close = () => {
    focusBack.current = true
    setEditing(false)
  }
  useEffect(() => {
    if (editing || !focusBack.current) return
    focusBack.current = false
    changeButton.current?.focus()
  }, [editing])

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

  return (
    <>
      {amounts.length > 0 && <p>{texts.incomes.perMonth(amounts)}</p>}
      {waiting !== null ? (
        <p className="text-note">{waiting}</p>
      ) : editing ? (
        <IncomeForm saved={saved} busy={write.busy} onSave={send} onCancel={close} />
      ) : (
        me && (
          <Button ref={changeButton} variant="blanc" size="petit" className="self-start" onClick={() => setEditing(true)}>
            {texts.incomes.change}
          </Button>
        )
      )}
      <SettingsWriteLine write={write} onRetry={({ cents }) => send(cents)} />
    </>
  )
}

function IncomeForm({ saved, busy, onSave, onCancel }: { saved: number | null; busy: boolean; onSave: (cents: number) => void; onCancel: () => void }) {
  const [typed, setTyped] = useState(saved === null ? '' : formatAmount(saved))
  const [invalid, setInvalid] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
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
