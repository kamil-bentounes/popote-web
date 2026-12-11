import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import type { CatalogPill, Charge, ChargeChange, ChargeSaid, Period, Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { Field } from '../../ui/Field'
import { formatAmount } from '../amount'
import { parseCharge } from './typedAmount'
import type { DraftWrite } from './useDraftWrites'
import { send, type DraftWrites } from './send'
import { WriteLine } from './WriteLine'

/**
 * Ce que la ligne ouverte dit : une pastille encore vide, et le thème où sa charge se range, ou une charge déjà cochée, à corriger.
 * Une pastille qui demande « loyer, ou crédit ? » porte le code et le nom de la charge si c'est un crédit (`credit`).
 */
export type Opened = { kind: 'new'; pastille: CatalogPill; theme: number; credit: { code: string; label: string } | null } | { kind: 'edit'; charge: Charge }

type Loan = 'rent' | 'credit'
const LOANS = ['rent', 'credit'] as const satisfies readonly Loan[]

/** À qui est une charge : `shared`, ou l'identifiant de la place qui la paie seule. */
type Owner = 'shared' | string

const PERIODS = ['month', 'quarter', 'year'] as const satisfies readonly Period[]
const euros = (cents: number) => ({ amount_cents: cents, currency: 'EUR' as const })
const ownerOf = (charge: Charge): Owner => (charge.scope === 'shared' ? 'shared' : (charge.owner_seat_id ?? 'shared'))

/**
 * La ligne ouverte sous les pastilles (spec du monde Budget, § 5.2) : combien, tous les combien, quand tombe la prochaine (par
 * trimestre ou par an), puis à qui. Une charge neuve n'a pas de « à qui » par défaut : le choisir l'envoie. Une charge cochée se
 * rouvre ici pour la corriger (seul ce qui change part, sur sa version), la donner à quelqu'un d'autre, ou la retirer. La ligne
 * reste ouverte tant que son écriture n'est pas notée : elle dit où elle en est, et se ferme une fois notée.
 */
export function ChargeLine({
  opened,
  setup,
  writes,
  onDone,
}: {
  opened: Opened
  setup: Setup
  writes: DraftWrites
  /** Notée (ou rien à noter) : la charge posée ou corrigée, pour y rendre le focus ; rien après un retrait. */
  onDone: (charge: string | undefined) => void
}) {
  const id = useId()
  const charge = opened.kind === 'edit' ? opened.charge : undefined
  const credit = opened.kind === 'new' ? opened.credit : null
  // « Loyer, ou crédit ? » : rien de choisi d'avance, comme « à qui ».
  const [loan, setLoan] = useState<Loan | null>(null)
  const title = charge?.label ?? (opened.kind === 'new' ? opened.pastille.label : '')
  const label = credit === null || loan === null ? title : loan === 'credit' ? credit.label : texts.line.loan.rent
  // Une charge neuve, ou celle qui en remplace une passée à quelqu'un d'autre, garde son identifiant d'un essai à l'autre.
  const [newId] = useState(() => crypto.randomUUID())
  const [typed, setTyped] = useState(charge ? formatAmount(charge.amount.amount_cents) : '')
  const [period, setPeriod] = useState<Period>(charge?.period ?? (opened.kind === 'new' ? opened.pastille.period : 'month'))
  const [due, setDue] = useState<number | null>(charge?.due_month ?? null)
  const [errors, setErrors] = useState({ amount: false, due: false, owner: false, loan: false })
  const amountRef = useRef<HTMLInputElement>(null)
  useEffect(() => amountRef.current?.focus(), [])

  const me = setup.places.find((place) => place.is_me)
  const other = setup.places.find((place) => !place.is_me)
  const otherName = other?.display_name ?? budget.partnerWithoutName
  const owners: { owner: Owner; text: string }[] = [
    { owner: 'shared', text: texts.line.shared },
    ...(me ? [{ owner: me.id, text: texts.line.mine }] : []),
    ...(other ? [{ owner: other.id, text: texts.line.theirs(otherName) }] : []),
  ]
  const current = charge ? ownerOf(charge) : null
  const failure = (charge && writes.failureOf({ kind: 'charge', id: charge.id })) || writes.failureOf({ kind: 'charge', id: newId })

  const save = (owner: Owner | null) => {
    const cents = parseCharge(typed)
    const dueMonth = period === 'month' ? null : due
    const next = { amount: cents === null, due: period !== 'month' && due === null, owner: owner === null, loan: credit !== null && loan === null }
    setErrors(next)
    if (cents === null || next.due || owner === null || next.loan) return
    const said = (): ChargeSaid => ({
      id: newId,
      scope: owner === 'shared' ? 'shared' : 'seat',
      owner_seat_id: owner === 'shared' ? null : owner,
      label,
      code: charge ? charge.code : credit !== null && loan === 'credit' ? credit.code : opened.kind === 'new' ? opened.pastille.code : null,
      theme: opened.kind === 'new' ? opened.theme : opened.charge.theme,
      amount: euros(cents),
      period,
      ...(dueMonth === null ? {} : { due_month: dueMonth }),
      nature: charge?.nature ?? (opened.kind === 'new' ? opened.pastille.nature : 'fixed'),
    })
    let write: DraftWrite
    if (charge === undefined) write = { kind: 'charge', charge: said(), key: nouvelleCle() }
    else if (owner !== current) write = { kind: 'charge-move', id: charge.id, charge: said(), key: nouvelleCle() }
    else {
      const change: ChargeChange = {
        ...(cents === charge.amount.amount_cents ? {} : { amount: euros(cents) }),
        ...(period === charge.period ? {} : { period }),
        ...(dueMonth === charge.due_month ? {} : { due_month: dueMonth }),
      }
      if (Object.keys(change).length === 0) return onDone(charge.id)
      write = { kind: 'charge-change', id: charge.id, change, key: nouvelleCle() }
    }
    send(writes, write, true, onDone)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    save(current)
  }

  return (
    <fieldset className="mt-2.5 flex min-w-0 flex-col gap-2 border-t-[2.5px] border-filet pt-2.5">
      <legend className="sr-seul">{title}</legend>
      <p aria-hidden="true" className="font-extrabold break-words">
        {title}
      </p>
      {credit !== null && (
        <Choices
          legend={texts.line.loan.question}
          name={`${id}-loan`}
          options={LOANS.map((value) => ({ value, text: texts.line.loan[value] }))}
          value={loan}
          onChange={setLoan}
          error={errors.loan ? texts.line.loan.missing : undefined}
        />
      )}
      {/* Seul le montant est dans le formulaire : « Entrée » l'envoie, avec la périodicité et à qui choisis à côté. */}
      <form noValidate onSubmit={submit}>
        <Field
          ref={amountRef}
          label={texts.line.amount}
          autoComplete="off"
          inputMode="decimal"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          erreur={errors.amount || failure?.status === 'invalid' ? texts.line.invalid : undefined}
        />
      </form>
        <Choices legend={texts.line.period} name={`${id}-period`} options={PERIODS.map((value) => ({ value, text: texts.line.periods[value] }))} value={period} onChange={setPeriod} />
        {period !== 'month' && (
          <Choices
            legend={texts.line.due}
            name={`${id}-due`}
            options={texts.line.months.map((text, index) => ({ value: index + 1, text }))}
            value={due}
            onChange={setDue}
            error={errors.due ? texts.line.dueMissing : undefined}
            columns
          />
        )}
        <div className="flex overflow-hidden rounded-[12px] border-[length:var(--trait-fin)] border-encre">
          {owners.map(({ owner, text }) => (
            <button
              key={owner}
              type="button"
              aria-pressed={owner === current}
              onClick={() => save(owner)}
              className={classes('min-h-11 flex-1 border-encre px-2 text-pastille font-extrabold not-first:border-l-[length:var(--trait-fin)]', owner === current ? 'bg-jaune' : 'bg-papier')}
            >
              {text}
            </button>
          ))}
        </div>
        {errors.owner && (
          <p role="alert" className="text-note text-erreur">
            {texts.line.whoseMissing(otherName)}
          </p>
        )}
        {charge && (
          <Button variant="danger" size="petit" className="self-start" onClick={() => send(writes, { kind: 'charge-remove', id: charge.id }, true, onDone)}>
            {texts.line.remove}
          </Button>
        )}
      <WriteLine writes={writes} failure={failure} pending={writes.pending} />
    </fieldset>
  )
}

/** Un choix parmi quelques-uns (la périodicité, le mois) : des boutons radio, dessinés comme des pastilles. */
function Choices<Value extends string | number>({
  legend,
  name,
  options,
  value,
  onChange,
  error,
  columns = false,
}: {
  legend: string
  name: string
  options: { value: Value; text: string }[]
  value: Value | null
  onChange: (value: Value) => void
  error?: string
  columns?: boolean
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-libelle font-extrabold">{legend}</legend>
      <div className={columns ? 'grid grid-cols-6 gap-1' : 'flex gap-1'}>
        {options.map((option) => (
          <label
            key={option.value}
            className={classes(
              'grid min-h-11 flex-1 cursor-pointer place-items-center rounded-[12px] border-[length:var(--trait-fin)] border-encre px-1 text-pastille font-extrabold has-focus-visible:outline-4 has-focus-visible:outline-offset-2 has-focus-visible:outline-encre',
              option.value === value ? 'bg-jaune' : 'bg-papier',
            )}
          >
            <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} className="sr-seul" />
            {option.text}
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-note text-erreur">
          {error}
        </p>
      )}
    </fieldset>
  )
}
