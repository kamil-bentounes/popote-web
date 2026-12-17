import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { Operation } from '../../api/ressources/budget-operations'
import {
  postHouseholdAdvance,
  type AdvanceDraft,
  type HouseholdAdvance,
  type HouseholdAdvanceBlock,
  type TwiceRefusal,
} from '../../api/ressources/budget-personal'
import { setupOptions, type Charge } from '../../api/ressources/budget-setup'
import { advances } from '../../textes/budget-advances'
import { budgetSetup } from '../../textes/budget-setup'
import type { Phrase } from '../../textes/budget'
import { operations } from '../../textes/budget-operations'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { useFocusFirstInvalid } from '../../ui/useFocusFirstInvalid'
import { useWrite } from '../advances/useWrite'
import { formatAmount } from '../amount'
import { dayOfMonth } from '../calendar'
import { Choices } from '../setup/Choices'
import { parseCharge, withDecimalComma } from '../setup/typedAmount'
import { StrongPhrase } from '../StrongPhrase'
import { inSentence } from '../words'
import { WriteLine } from './WriteLine'

const texts = operations.forHousehold

type Sent = { block: HouseholdAdvanceBlock; charge: Charge }

/**
 * Le bloc de « Oui, pour le foyer » (spec du monde Budget, § 8.1 et § 9) : le brouillon de l'API, et rien n'est noté avant « Valider ».
 * « Modifier » ouvre le montant, au plus celui de l'opération, et la charge à deux ; sans charge du foyer que le libellé évoque, ce
 * choix s'ouvre d'emblée. La nature d'une charge vient de la mise en place : le bloc attend de la lire.
 */
export function HouseholdAdvanceDraft({ operation, draft, onNoted }: { operation: Operation; draft: AdvanceDraft; onNoted: (advance: HouseholdAdvance['advance']) => void }) {
  const { data: setup } = useQuery(setupOptions)
  if (setup === undefined) return null
  const shared = setup.charges.filter((charge) => charge.scope === 'shared')
  return <Draft operation={operation} draft={draft} shared={shared} onNoted={onNoted} />
}

function Draft({
  operation,
  draft,
  shared,
  onNoted,
}: {
  operation: Operation
  draft: AdvanceDraft
  shared: readonly Charge[]
  onNoted: (advance: HouseholdAdvance['advance']) => void
}) {
  const queryClient = useQueryClient()
  const id = useId()
  const most = draft.amount.amount_cents
  const [chargeId, setChargeId] = useState(() => shared.find((charge) => charge.id === draft.charge_id)?.id ?? null)
  const [typed, setTyped] = useState(() => formatAmount(most))
  const [editing, setEditing] = useState(chargeId === null)
  const [tried, setTried] = useState(false)
  const [twice, setTwice] = useState<Phrase | null>(null)
  const recapRef = useRef<HTMLParagraphElement>(null)
  const amountRef = useRef<HTMLInputElement>(null)
  const twiceRef = useRef<HTMLParagraphElement>(null)
  const { form, refused } = useFocusFirstInvalid<HTMLFormElement>()
  // Le focus va au montant quand « Modifier » ouvre la saisie, jamais quand elle s'ouvre seule avec le bloc.
  const focusAmount = useRef(false)

  useEffect(() => recapRef.current?.focus(), [])
  useEffect(() => {
    if (!editing || !focusAmount.current) return
    focusAmount.current = false
    amountRef.current?.focus()
  }, [editing])
  useEffect(() => {
    if (twice) twiceRef.current?.focus()
  }, [twice])

  const validation = useWrite(
    `household-advance-${operation.id}`,
    ({ block }: Sent, key) => postHouseholdAdvance(operation.id, block, key),
    (outcome, { charge }) => {
      if (outcome.status !== 'noted') return setTwice(twicePhrase(outcome, charge.label))
      // L'avance allège un virement et l'opération quitte « À ranger » : tout le budget se relit.
      void queryClient.invalidateQueries({ queryKey: ['budget'] })
      onNoted(outcome.advance)
    },
  )

  const charge = shared.find((one) => one.id === chargeId)
  const cents = parseCharge(typed)
  const amountValid = cents !== null && cents <= most
  const shown = formatAmount(amountValid ? cents : most)
  const withComma = withDecimalComma(typed)

  const validate = (event: FormEvent) => {
    event.preventDefault()
    setTried(true)
    if (charge === undefined || !amountValid) {
      setEditing(true)
      return refused()
    }
    validation.start({
      block: { charge_id: charge.id, kind: charge.nature, amount: { amount_cents: cents, currency: 'EUR' }, incurred_on: draft.incurred_on },
      charge,
    })
  }
  const modify = () => {
    focusAmount.current = true
    setEditing(true)
  }

  return (
    <form ref={form} noValidate onSubmit={validate} aria-labelledby={`${id}-recap`} className="mt-2.25 flex min-w-0 flex-col gap-2">
      <p ref={recapRef} id={`${id}-recap`} tabIndex={-1} className="text-note">
        <StrongPhrase phrase={texts.draft(charge?.label ?? null, shown)} />
      </p>
      {twice ? (
        <p ref={twiceRef} tabIndex={-1} className="bulle text-texte">
          <StrongPhrase phrase={twice} />
        </p>
      ) : (
        <>
          {editing && (
            <>
              <Field
                ref={amountRef}
                label={texts.amountField}
                autoComplete="off"
                inputMode="decimal"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                erreur={tried && !amountValid ? (withComma === null ? texts.amountInvalid(formatAmount(most)) : budgetSetup.line.decimalComma(withComma)) : undefined}
              />
              <Choices
                legend={texts.chargeField}
                name={`${id}-charge`}
                options={shared.map((one) => ({ value: one.id, text: one.label }))}
                value={chargeId}
                onChange={setChargeId}
                error={tried && charge === undefined ? texts.chargeMissing : undefined}
                wrap
              />
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="petit" busy={validation.busy} pause={validation.pending}>
              {texts.validate}
            </Button>{' '}
            {!editing && (
              <Button variant="blanc" size="petit" pause={validation.busy || validation.pending} onClick={modify}>
                {texts.modify}
              </Button>
            )}
          </div>
        </>
      )}
      <WriteLine
        name={`household-advance-${operation.id}`}
        pending={validation.pending}
        failure={validation.failure}
        onRetry={validation.retry}
        onVerify={validation.retry}
      />
    </form>
  )
}

/** « Pas deux fois » (§ 9) : « **L'électricité est déjà passée** sur le compte joint, le 10. », ou déjà avancée ce mois-ci. */
const twicePhrase = (refusal: TwiceRefusal, label: string): Phrase =>
  refusal.status === 'deja_passee'
    ? advances.outcome.alreadyPassed(label, inSentence(label), dayOfMonth(refusal.paid_on))
    : advances.outcome.alreadyAdvanced(label, inSentence(label))
