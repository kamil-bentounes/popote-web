import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { Operation } from '../../api/ressources/budget-operations'
import {
  postSuggestionDismissal,
  postSuggestionValidation,
  suggestionOptions,
  type ChargeOfSuggestion,
  type Suggestion,
} from '../../api/ressources/budget-personal'
import { catalogOptions, type CatalogTheme, type Charge } from '../../api/ressources/budget-setup'
import { budgetSetup } from '../../textes/budget-setup'
import { operations } from '../../textes/budget-operations'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { useFocusFirstInvalid } from '../../ui/useFocusFirstInvalid'
import { useWrite } from '../advances/useWrite'
import { formatAmount } from '../amount'
import { Choices } from '../setup/Choices'
import { dueChoices, upcomingDue } from '../setup/dueMonths'
import { chargeAmountError, parseCharge } from '../setup/typedAmount'
import { StrongPhrase } from '../StrongPhrase'
import { WriteLine } from './WriteLine'

const texts = operations.suggestion
const line = budgetSetup.line

type Period = ChargeOfSuggestion['period']
const PERIODS = ['month', 'quarter', 'year'] as const satisfies readonly Period[]
// La borne de l'API (`ChargeDeLaSuggestion.name`).
const NAME_MAX = 80

/**
 * « Je l'ajoute à tes charges ? » (spec du monde Budget, § 8.1) : Popote propose d'ajouter un débit « Pas prévu » de mon compte à
 * mes charges « à moi ». Un récapitulatif, puis « Valider », « Modifier » ou « Non, juste cette fois » ; rien n'est ajouté avant
 * « Valider ». Une suggestion déjà écartée ou validée ne se repose pas ; si l'API ne la rend pas, rien ne se montre.
 */
export function ChargeSuggestion({ operation, onAdded, onDismissed }: { operation: Operation; onAdded: (name: string) => void; onDismissed: () => void }) {
  const { data: suggestion } = useQuery(suggestionOptions(operation.id))
  const { data: catalog } = useQuery(catalogOptions)
  if (suggestion?.state !== 'open' || catalog === undefined) return null
  return <OpenSuggestion operation={operation} suggestion={suggestion} themes={catalog.themes} onAdded={onAdded} onDismissed={onDismissed} />
}

function OpenSuggestion({
  operation,
  suggestion,
  themes,
  onAdded,
  onDismissed,
}: {
  operation: Operation
  suggestion: Suggestion
  themes: readonly CatalogTheme[]
  onAdded: (name: string) => void
  onDismissed: () => void
}) {
  const queryClient = useQueryClient()
  const id = useId()
  const cents = Math.abs(operation.amount.amount_cents)
  const [name, setName] = useState(suggestion.suggested_name ?? '')
  const [typed, setTyped] = useState(() => formatAmount(cents))
  const [period, setPeriod] = useState<Period>('month')
  const [due, setDue] = useState<number | null>(null)
  const [theme, setTheme] = useState(suggestion.theme)
  // Une enseigne que le catalogue ne connaît pas n'a ni nom ni thème : la saisie s'ouvre d'emblée.
  const [editing, setEditing] = useState(suggestion.suggested_name === null || suggestion.theme === null)
  const [errors, setErrors] = useState({ name: false, amount: false, due: false, theme: false })
  const [existing, setExisting] = useState<Charge | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const { form, refused } = useFocusFirstInvalid<HTMLFormElement>()
  // Le focus va au nom quand « Modifier » ouvre la saisie, jamais quand elle s'ouvre seule avec l'écran.
  const focusName = useRef(false)
  useEffect(() => {
    if (!editing || !focusName.current) return
    focusName.current = false
    nameRef.current?.focus()
  }, [editing])

  const settle = (next: Suggestion) => queryClient.setQueryData(suggestionOptions(operation.id).queryKey, next)
  const validation = useWrite(
    `suggestion-${suggestion.id}-validation`,
    (charge: ChargeOfSuggestion, key) => postSuggestionValidation(suggestion.id, charge, key),
    (outcome, charge) => {
      if (outcome.status === 'exists') {
        setExisting(outcome.existing)
        setEditing(true)
        return 'again'
      }
      settle(outcome.suggestion)
      // La charge posée fait monter le « prévu » de son thème, l'opération est rangée : tout le budget se relit.
      void queryClient.invalidateQueries({ queryKey: ['budget'] })
      onAdded(charge.name)
    },
  )
  const dismissal = useWrite(
    `suggestion-${suggestion.id}-dismissal`,
    (_: null, key) => postSuggestionDismissal(suggestion.id, key),
    (dismissed) => {
      settle(dismissed)
      onDismissed()
    },
  )
  const writing = validation.busy || validation.pending || dismissal.busy || dismissal.pending

  const validate = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    const amount = parseCharge(typed)
    const dueMonth = period === 'month' ? null : due
    const next = { name: trimmed === '', amount: amount === null, due: period !== 'month' && dueMonth === null, theme: theme === null }
    setErrors(next)
    if (trimmed === '' || amount === null || next.due || theme === null) {
      setEditing(true)
      return refused()
    }
    setExisting(null)
    validation.start({ name: trimmed, amount: { amount_cents: amount, currency: 'EUR' }, period, theme, ...(dueMonth === null ? {} : { due_month: dueMonth }) })
  }
  const choosePeriod = (next: Period) => {
    setPeriod(next)
    setDue((month) => upcomingDue(month, suggestion.month, next))
  }
  const modify = () => {
    focusName.current = true
    setEditing(true)
  }

  const retry = () => (validation.failure ? validation.retry() : dismissal.retry())

  const themeLabel = themes.find((known) => known.number === theme)?.label
  const recap: [string, string][] = [
    [texts.name, name],
    [texts.amount, formatAmount(cents)],
    [texts.period, line.periods[period]],
    [texts.theme, themeLabel ?? texts.noTheme],
    [texts.owner, texts.mine],
  ]
  return (
    <fieldset aria-labelledby={`${id}-ask`} className="mt-2.25 flex min-w-0 flex-col gap-1.5">
      <p id={`${id}-ask`} className="text-note">
        <StrongPhrase phrase={texts.ask(suggestion.suggested_name, formatAmount(cents))} />
      </p>{' '}
      <form ref={form} noValidate onSubmit={validate} className="flex flex-col gap-2">
        {editing ? (
          <>
            <Field
              ref={nameRef}
              label={texts.nameField}
              autoComplete="off"
              maxLength={NAME_MAX}
              placeholder={texts.unnamed}
              value={name}
              onChange={(event) => setName(event.target.value)}
              erreur={errors.name ? texts.nameMissing : undefined}
            />
            <Field
              label={line.amount}
              autoComplete="off"
              inputMode="decimal"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              erreur={errors.amount ? chargeAmountError(typed) : undefined}
            />
            <Choices
              legend={line.period}
              name={`${id}-period`}
              options={PERIODS.map((value) => ({ value, text: line.periods[value] }))}
              value={period}
              onChange={choosePeriod}
            />
            {period !== 'month' && (
              <Choices
                legend={line.due}
                name={`${id}-due`}
                options={dueChoices(suggestion.month, period)}
                value={due}
                onChange={setDue}
                error={errors.due ? line.dueMissing : undefined}
                columns={period === 'year'}
              />
            )}
            <Choices
              legend={texts.themeField}
              name={`${id}-theme`}
              options={themes.map((known) => ({ value: known.number, text: known.label }))}
              value={theme}
              onChange={setTheme}
              error={errors.theme ? texts.themeMissing : undefined}
              wrap
            />
          </>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 text-note">
            {recap.map(([term, value]) => (
              <Fragment key={term}>
                <dt className="texte-doux">{term}</dt> <dd className="font-extrabold break-words">{value}</dd>{' '}
              </Fragment>
            ))}
          </dl>
        )}
        {existing && (
          <p role="alert" className="text-note">
            {texts.exists(existing.label, formatAmount(existing.amount.amount_cents), budgetSetup.summary.per[existing.period])}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="petit" busy={validation.busy} pause={writing}>
            {texts.validate}
          </Button>{' '}
          {!editing && (
            <Button variant="blanc" size="petit" pause={writing} onClick={modify}>
              {texts.modify}
            </Button>
          )}{' '}
          <Button variant="blanc" size="petit" busy={dismissal.busy} pause={writing} onClick={() => dismissal.start(null)}>
            {texts.dismiss}
          </Button>
        </div>
      </form>
      <WriteLine
        name={`suggestion-${suggestion.id}`}
        pending={validation.pending || dismissal.pending}
        failure={validation.failure ?? dismissal.failure}
        onRetry={retry}
        onVerify={retry}
      />
    </fieldset>
  )
}
