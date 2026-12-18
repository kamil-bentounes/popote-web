import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { choicesOptions, type ChosenLabel, type Operation } from '../../api/ressources/budget-operations'
import { postHouseholdAnswer, type AdvanceDraft } from '../../api/ressources/budget-personal'
import { operations as texts } from '../../textes/budget-operations'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { classes } from '../../ui/classes'
import { Coche } from '../../ui/icones'
import { DoublePayment } from '../advances/DoublePayment'
import { useWrite } from '../advances/useWrite'
import { formatSignedAmount } from '../amount'
import { formatOperationDay } from '../calendar'
import { ChargeSuggestion } from './ChargeSuggestion'
import { HouseholdAdvanceDraft } from './HouseholdAdvanceDraft'
import { fitsDirection, labelText, offersForHousehold, personalQuestionOf, sameLabel, type Said } from './labels'
import { PersonalQuestion } from './PersonalQuestion'
import type { LabelWrites, ListName } from './useLabelWrites'
import { WriteLine } from './WriteLine'

interface RowProps {
  operation: Operation
  list: ListName
  /** Le mois du budget : une opération d'un autre mois dit le sien. */
  month: string | undefined
  writes: LabelWrites
  /** « Tout valider » a rangé la liste : la ligne prend sa coche avant le retour à l'écran Budget. */
  celebrated?: boolean
  onOpen?: (operation: Operation) => void
  /** Un geste de la ligne a rangé l'opération (la charge « à moi » ajoutée, l'avance notée) : Popote le dit, la ligne s'en va. */
  onSay?: (said: Said) => void
  /** Arrivée depuis cette opération (l'écran Budget, « Mon compte ») : ses choix s'ouvrent, le focus sur son étiquette. */
  arrived?: boolean
  /** C'est à elle que Popote demande « Je l'ajoute à tes charges ? » : une seule à la fois sur l'écran (`useSuggestionTurn`). */
  suggests?: boolean
}

/**
 * Une opération (spec du monde Budget, § 8) : le libellé de la banque tel quel (du texte, jamais du HTML), le montant signé, le jour,
 * comment Popote a trouvé l'étiquette, et l'étiquette, qu'on touche pour la corriger. Le point du mois validé pendant que l'écran est
 * ouvert, l'API refuse la correction, et la ligne le dit.
 */
export function OperationRow({ operation, list, month, writes, celebrated = false, onOpen, onSay, arrived = false, suggests = false }: RowProps) {
  const [open, setOpen] = useState(arrived)
  const labelRef = useRef<HTMLButtonElement>(null)
  const bankId = useId()
  const question = personalQuestionOf(operation)
  const choicesId = useId()
  const validated = celebrated || operation.status === 'validated'
  // Une charge du mois que Popote a reconnue sans estimer : dite telle, comme un poste estimé ; jamais celle que la personne a choisie.
  const recognized = operation.status === 'to_sort' && operation.label?.kind === 'fixed' && !operation.chosen
  const proposed = operation.estimated ? texts.label.estimated : recognized ? texts.label.fixedCharge : null
  const failure = writes.failureOf(operation.id)
  // « C'était pour le foyer » choisi parmi les étiquettes : l'API rend le brouillon de l'avance, que le bloc récapitule (§ 8.1).
  const [draft, setDraft] = useState<AdvanceDraft | null>(null)
  const forHousehold = useWrite(
    `for-household-choice-${operation.id}`,
    (answer: 'yes', key) => postHouseholdAnswer(operation.id, answer, key),
    (advanceDraft) => setDraft(advanceDraft),
  )
  const offered = onSay !== undefined && !celebrated && offersForHousehold(operation)

  // La coque pose le focus de l'arrivée sur `data-focus-arrivee`, après cet effet quand l'opération était déjà lue ; la ligne le pose
  // elle-même quand l'opération est lue après l'arrivée.
  useEffect(() => {
    if (arrived) labelRef.current?.focus()
  }, [arrived])

  const close = () => {
    setOpen(false)
    labelRef.current?.focus()
  }
  const choose = (label: ChosenLabel) => {
    setDraft(null)
    if (operation.label === null || !sameLabel(operation.label, label)) writes.choose(operation, list, label)
    close()
  }
  // Le bloc qui s'ouvre prend le focus sur son récapitulatif.
  const chooseForHousehold = () => {
    setOpen(false)
    forHousehold.start('yes')
  }
  const toggle = () => {
    if (!open) onOpen?.(operation)
    setOpen(!open)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    close()
  }

  const pill = classes(
    'pastille relative shrink-0 px-2.75 py-1.25 text-note font-extrabold not-focus-visible:shadow-dur-petit',
    // La zone d'appui dépasse le dessin : 44 px de haut au moins.
    "after:absolute after:inset-x-0 after:-inset-y-2 after:content-['']",
    validated
      ? 'bg-menthe-pale not-focus-visible:shadow-none'
      : operation.label === null
        ? 'bg-tomate-pale'
        : 'bg-papier',
  )
  const content = (
    <>
      {operation.label === null ? texts.label.unknown : labelText(operation.label)}
      {validated && (
        <>
          <Coche className="ml-1 size-4" />
          <span className="sr-seul"> {texts.validated}</span>
        </>
      )}
    </>
  )

  return (
    <li className="border-t-[2.5px] border-filet py-2.25 first:border-t-0">
      <div className="flex items-baseline justify-between gap-2">
        <span id={bankId} className={classes('min-w-0 text-pastille font-extrabold tracking-wide texte-doux', open ? 'wrap-anywhere' : 'truncate')}>
          {operation.bank_label}
        </span>{' '}
        <SignedAmount cents={Math.abs(operation.amount.amount_cents)} direction={operation.direction} />
      </div>{' '}
      <div className="mt-1.25 flex items-center gap-1.5">
        <span className="mr-auto text-pastille texte-doux">{formatOperationDay(operation.date, operation.counted_month, month)}</span>{' '}
        {proposed !== null && (
          <Badge tone={operation.estimated ? 'lilas' : 'menthe'} className="px-2 py-0.5">
            {proposed}
          </Badge>
        )}{' '}
        {celebrated ? (
          <span className={pill}>{content}</span>
        ) : (
          <button
            ref={labelRef}
            type="button"
            data-focus-arrivee={arrived || undefined}
            className={pill}
            aria-expanded={open}
            aria-controls={open ? choicesId : undefined}
            aria-describedby={bankId}
            onClick={toggle}
            onKeyDown={onKeyDown}
          >
            {content}
          </button>
        )}
      </div>
      {open && <Choices id={choicesId} operation={operation} onChoose={choose} onForHousehold={offered ? chooseForHousehold : undefined} onKeyDown={onKeyDown} />}
      {list === 'to_sort' && !celebrated && <DoublePayment operation={operation} />}
      <WriteLine
        name={operation.id}
        pending={writes.pendingFor(operation.id)}
        failure={failure?.status}
        said={failure?.status === 'taken' ? failure.said : undefined}
        onRetry={() => failure && writes.retry(failure)}
        onVerify={() => failure && writes.verify(failure)}
      />
      {offered && (
        <WriteLine
          name={`for-household-choice-${operation.id}`}
          pending={forHousehold.pending}
          failure={forHousehold.failure}
          onRetry={forHousehold.retry}
          onVerify={forHousehold.retry}
        />
      )}
      {onSay && draft && (
        <HouseholdAdvanceDraft
          operation={operation}
          draft={draft}
          onNoted={(advance) => {
            setDraft(null)
            onSay({ kind: 'advanced', advance })
          }}
        />
      )}
      {onSay && list === 'to_sort' && !celebrated && question && (
        <PersonalQuestion operation={operation} question={question} labelRef={labelRef} onAdvanced={(advance) => onSay({ kind: 'advanced', advance })} />
      )}
      {onSay && !celebrated && suggests && (
        <ChargeSuggestion operation={operation} onAdded={(name) => onSay({ kind: 'added', name })} onDismissed={() => labelRef.current?.focus()} />
      )}
    </li>
  )
}

/**
 * « −63,40 € » ; un crédit, « +691,00 € » à l'œil, « reçu : 691,00 € » au lecteur d'écran (§ 8). Le montant se donne sans signe :
 * le sens le dit.
 */
export function SignedAmount({ cents, direction }: { cents: number; direction: 'debit' | 'credit' }) {
  const written = formatSignedAmount(cents, direction)
  if (direction === 'debit') return <span className="titre shrink-0 text-champ font-semibold">{written}</span>
  return (
    <span className="titre shrink-0 text-champ font-semibold">
      <span aria-hidden="true">{written}</span> <span className="sr-seul">{texts.received(written.slice(1))}</span>
    </span>
  )
}

/** Les étiquettes possibles de l'opération, lues à l'ouverture ; celles d'un autre sens ne sont jamais montrées (§ 8). */
function Choices({
  id,
  operation,
  onChoose,
  onForHousehold,
  onKeyDown,
}: {
  id: string
  operation: Operation
  onChoose: (label: ChosenLabel) => void
  /** « C'était pour le foyer », proposé avant « Virement vers le compte joint » et les étiquettes qui ne rangent pas une charge. */
  onForHousehold?: () => void
  onKeyDown: (event: KeyboardEvent) => void
}) {
  const { data, isError, refetch } = useQuery(choicesOptions(operation.id))
  const advanceNoteId = useId()
  if (isError && data === undefined) {
    return (
      <div id={id} className="mt-2.25 flex flex-wrap items-center gap-2">
        <p className="text-note">{texts.choicesFailed}</p>
        <Button variant="jaune" size="petit" onClick={() => void refetch()} onKeyDown={onKeyDown}>
          {texts.write.retry}
        </Button>
      </div>
    )
  }
  if (data === undefined) {
    return (
      <p id={id} className="mt-2.25 text-note texte-doux">
        {texts.choicesLoading}
      </p>
    )
  }
  const shown = data.choices.filter((choice) => fitsDirection(choice.kind, operation.direction))
  const charges = shown.filter((choice) => choice.kind === 'post' || choice.kind === 'fixed')
  const others = shown.filter((choice) => choice.kind !== 'post' && choice.kind !== 'fixed')
  // Rangée autrement, l'opération perso « pour le foyer » annule l'avance qu'elle avait notée : c'est dit avant le choix.
  const advanceNoted = operation.label?.kind === 'for_household'
  const item = (choice: ChosenLabel) => {
    const current = operation.label !== null && sameLabel(operation.label, choice)
    return (
      <li key={`${choice.kind}-${choice.charge_id ?? ''}-${choice.seat_id ?? ''}`}>
        <Button
          variant={current ? 'jaune' : 'blanc'}
          size="petit"
          aria-pressed={current}
          aria-describedby={advanceNoted ? advanceNoteId : undefined}
          onClick={() => onChoose(choice)}
          onKeyDown={onKeyDown}
        >
          {labelText(choice)}
        </Button>
      </li>
    )
  }
  return (
    <>
      <ul id={id} aria-label={texts.choices} className="mt-2.25 flex flex-wrap gap-1.75">
        {charges.map(item)}
        {onForHousehold && (
          <li>
            <Button variant="blanc" size="petit" aria-pressed={false} onClick={onForHousehold} onKeyDown={onKeyDown}>
              {texts.forHousehold.choice}
            </Button>
          </li>
        )}
        {others.map(item)}
      </ul>
      {advanceNoted && (
        <p id={advanceNoteId} className="mt-1.75 text-note texte-doux">
          {texts.forHousehold.relabelCancelsAdvance}
        </p>
      )}
    </>
  )
}
