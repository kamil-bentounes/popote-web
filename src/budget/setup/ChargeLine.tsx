import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import type { CatalogPill, Charge, ChargeChange, ChargeSaid, Period, Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { Field } from '../../ui/Field'
import { formatAmount } from '../amount'
import { Choices } from './Choices'
import { dueChoices, upcomingDue } from './dueMonths'
import { isOf } from './pills'
import { chargeAmountError, parseCharge } from './typedAmount'
import type { DraftWrite } from './useDraftWrites'
import { send, type DraftWrites } from './send'
import { WriteLine } from './WriteLine'

/**
 * Ce que la ligne ouverte dit : une pastille encore vide, et le thème où sa charge se range, ou une charge déjà cochée, à corriger.
 * Une pastille qui demande « loyer, ou crédit ? », vide comme cochée, porte le code et le nom de la charge si c'est un crédit, et le
 * code d'un loyer (`credit`) : rouverte, la charge se corrige de l'un en l'autre. Une charge cochée porte sa pastille du catalogue
 * quand la carte peut en poser une autre à côté (`pastille`).
 */
export type Opened =
  | { kind: 'new'; pastille: CatalogPill; theme: number; credit: LoanCodes | null }
  | { kind: 'edit'; charge: Charge; credit: LoanCodes | null; pastille: CatalogPill | null }
export type LoanCodes = { code: string; label: string; rent: string }

/** Ce que la carte demande à sa ligne ouverte avant de passer plus loin. */
export type LineHandle = {
  /** Une saisie ni notée ni en route : la ligne l'envoie, ou demande ce qui manque, et dit `true` ; `false` s'il n'y a rien à garder. */
  keep: () => boolean
}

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
 * rouvre ici pour la corriger (seul ce qui change part, sur sa version), la donner à quelqu'un d'autre, la retirer, ou en ajouter une
 * autre de la même pastille pour qui n'en a pas encore. La ligne reste ouverte tant que son écriture n'est pas notée : elle dit où
 * elle en est, et se ferme une fois notée. Le focus va à la première question sans réponse : en ouvrant la ligne, puis à chaque essai.
 */
export function ChargeLine({
  opened,
  setup,
  writes,
  onDone,
  onAnother,
  ref,
}: {
  opened: Opened
  setup: Setup
  writes: DraftWrites
  /** Notée (ou rien à noter) : la charge posée ou corrigée, pour y rendre le focus ; rien après un retrait. */
  onDone: (charge: string | undefined) => void
  /** « En ajouter une autre » : la ligne d'une charge neuve de la même pastille. */
  onAnother: () => void
  ref?: Ref<LineHandle>
}) {
  const id = useId()
  const charge = opened.kind === 'edit' ? opened.charge : undefined
  const credit = opened.credit
  // « Loyer, ou crédit ? » : rien de choisi d'avance sur une pastille vide, comme « à qui » ; celui de la charge, rouverte.
  const initialLoan = credit === null || charge === undefined ? null : charge.code === credit.code ? 'credit' : 'rent'
  const [loan, setLoan] = useState<Loan | null>(initialLoan)
  const title = charge?.label ?? (opened.kind === 'new' ? opened.pastille.label : '')
  const label = credit === null || loan === initialLoan ? title : loan === 'credit' ? credit.label : texts.line.loan.rent
  // Une charge neuve, ou celle qui en remplace une passée à quelqu'un d'autre, garde son identifiant d'un essai à l'autre.
  const [newId] = useState(() => crypto.randomUUID())
  const [typed, setTyped] = useState(charge ? formatAmount(charge.amount.amount_cents) : '')
  const [period, setPeriod] = useState<Period>(charge?.period ?? (opened.kind === 'new' ? opened.pastille.period : 'month'))
  // Une prochaine se choisit parmi les mois à venir du cycle : celle d'une charge rouverte s'y montre à sa place dans le cycle.
  const shownDue = charge ? upcomingDue(charge.due_month, setup.month, charge.period) : null
  const [due, setDue] = useState(shownDue)
  const [errors, setErrors] = useState({ amount: false, due: false, owner: false, loan: false })
  const loanRef = useRef<HTMLInputElement>(null)
  const amountRef = useRef<HTMLInputElement>(null)
  const dueRef = useRef<HTMLInputElement>(null)
  const firstOwnerRef = useRef<HTMLButtonElement>(null)
  const asksLoanFirst = initialLoan === null && credit !== null
  useEffect(() => (asksLoanFirst ? loanRef : amountRef).current?.focus(), [asksLoanFirst])

  const me = setup.places.find((place) => place.is_me)
  const other = setup.places.find((place) => !place.is_me)
  const otherName = other?.display_name ?? budget.partnerWithoutName
  // En pause (§ 11.5), rien ne se pose à un seul : une charge ne passe ni à deux ni à la place partie.
  const paused = setup.state === 'paused'
  const everyOwner: { owner: Owner; text: string }[] = [
    ...(paused ? [] : [{ owner: 'shared', text: texts.line.shared }]),
    ...(me ? [{ owner: me.id, text: texts.line.mine }] : []),
    ...(other && !paused ? [{ owner: other.id, text: texts.line.theirs(otherName) }] : []),
  ]
  // Qui a déjà la charge d'une pastille ne s'en voit pas poser une autre : l'API y reconnaîtrait la sienne (§ 5, « À deux en même temps »).
  const freeOwners = (pastille: CatalogPill) =>
    everyOwner.filter(({ owner }) => !setup.charges.some((said) => isOf(pastille, said) && ownerOf(said) === owner))
  const owners = opened.kind === 'new' ? freeOwners(opened.pastille) : everyOwner
  const another = opened.kind === 'edit' && opened.pastille !== null && freeOwners(opened.pastille).length > 0
  const current = charge ? ownerOf(charge) : null
  // Le « à qui » d'une charge neuve déjà envoyée : un échec la laisse ouverte, et la garder la rejoue telle qu'elle était partie.
  const [chosen, setChosen] = useState<Owner | null>(current)
  const failure = (charge && writes.failureOf({ kind: 'charge', id: charge.id })) || writes.failureOf({ kind: 'charge', id: newId })

  const save = (owner: Owner | null, asked = false) => {
    const cents = parseCharge(typed)
    const dueMonth = period === 'month' ? null : due
    const next = { amount: cents === null, due: period !== 'month' && due === null, owner: owner === null, loan: credit !== null && loan === null }
    setErrors(next)
    if (cents === null || next.due || owner === null || next.loan) {
      // « À qui » manquant ne déplace rien après « Entrée » ; demandé par la carte, le focus va à ses boutons, que l'alerte nomme.
      ;(next.loan ? loanRef : next.amount ? amountRef : next.due ? dueRef : asked ? firstOwnerRef : null)?.current?.focus()
      return
    }
    setChosen(owner)
    const said = (): ChargeSaid => ({
      id: newId,
      scope: owner === 'shared' ? 'shared' : 'seat',
      owner_seat_id: owner === 'shared' ? null : owner,
      label,
      code: credit !== null && loan !== null ? (loan === 'credit' ? credit.code : credit.rent) : charge ? charge.code : opened.kind === 'new' ? opened.pastille.code : null,
      theme: opened.kind === 'new' ? opened.theme : opened.charge.theme,
      amount: euros(cents),
      period,
      ...(dueMonth === null ? {} : { due_month: dueMonth }),
      nature: charge?.nature ?? (opened.kind === 'new' ? opened.pastille.nature : 'fixed'),
      from_forgotten: false,
    })
    let write: DraftWrite
    if (charge === undefined) write = { kind: 'charge', charge: said(), key: nouvelleCle() }
    // Un loyer devenu crédit change de code : comme pour un autre « à qui », la neuve remplace l'ancienne.
    else if (owner !== current || loan !== initialLoan) write = { kind: 'charge-move', id: charge.id, charge: said(), key: nouvelleCle() }
    else {
      const change: ChargeChange = {
        ...(cents === charge.amount.amount_cents ? {} : { amount: euros(cents) }),
        ...(period === charge.period ? {} : { period }),
        ...(dueMonth === (period === charge.period ? shownDue : charge.due_month) ? {} : { due_month: dueMonth }),
      }
      if (Object.keys(change).length === 0) return onDone(charge.id)
      write = { kind: 'charge-change', id: charge.id, change, key: nouvelleCle() }
    }
    send(writes, write, true, onDone)
  }

  // Ce qui est tapé et que le brouillon n'a pas encore : une charge neuve dont le montant est écrit, une charge rouverte qui a changé.
  const unsaved = () => {
    if (writes.busy({ kind: 'charge', id: newId }) || (charge !== undefined && writes.busy({ kind: 'charge', id: charge.id }))) return false
    if (charge === undefined) return typed.trim() !== ''
    return typed !== formatAmount(charge.amount.amount_cents) || period !== charge.period || due !== shownDue || loan !== initialLoan
  }
  useImperativeHandle(ref, () => ({
    keep: () => {
      if (!unsaved()) return false
      save(chosen, true)
      return true
    },
  }))

  const choosePeriod = (next: Period) => {
    setPeriod(next)
    setDue((month) => upcomingDue(month, setup.month, next))
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    save(chosen)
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
          ref={loanRef}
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
          erreur={errors.amount || failure?.status === 'invalid' ? chargeAmountError(typed) : undefined}
        />
      </form>
        <Choices legend={texts.line.period} name={`${id}-period`} options={PERIODS.map((value) => ({ value, text: texts.line.periods[value] }))} value={period} onChange={choosePeriod} />
        {period !== 'month' && (
          <Choices
            legend={texts.line.due}
            name={`${id}-due`}
            options={dueChoices(setup.month, period)}
            ref={dueRef}
            value={due}
            onChange={setDue}
            error={errors.due ? texts.line.dueMissing : undefined}
            columns={period === 'year'}
          />
        )}
        <div className="flex overflow-hidden rounded-[12px] border-[length:var(--trait-fin)] border-encre">
          {owners.map(({ owner, text }, index) => (
            <button
              key={owner}
              ref={index === 0 ? firstOwnerRef : undefined}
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
        {other !== undefined && current === other.id && <p className="text-note">{texts.line.takesBack(otherName)}</p>}
        {another && (
          <Button variant="blanc" size="petit" className="self-start" onClick={onAnother}>
            {texts.line.another}
          </Button>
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
