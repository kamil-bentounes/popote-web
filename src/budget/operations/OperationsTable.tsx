import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import type { Operation } from '../../api/ressources/budget-operations'
import { operations as texts } from '../../textes/budget-operations'
import { budgetPersonal } from '../../textes/budget-personal'
import { Avatar } from '../../ui/Avatar'
import { Badge } from '../../ui/Badge'
import { classes } from '../../ui/classes'
import { Coche } from '../../ui/icones'
import type { MemberTone } from '../../ui/memberTone'
import { Table, type TableColumn } from '../../ui/Table'
import { formatOperationDay } from '../calendar'
import { labelText } from './labels'
import { SignedAmount } from './OperationRow'

/** Le titulaire d'un compte perso qui n'est pas le mien : son prénom, et sa couleur de membre, celle qu'il a partout ailleurs. */
export interface Holder {
  name: string
  tone: MemberTone
}

/** L'avatar du titulaire d'un compte perso, tel qu'il ouvre chacune de ses lignes. */
export function HolderAvatar({ holder }: { holder: Holder }) {
  return (
    <Avatar
      name={budgetPersonal.accountOf(holder.name)}
      letter={holder.name.charAt(0).toUpperCase()}
      tone={holder.tone}
      className="size-7 shrink-0 rounded-[10px] text-note shadow-none"
    />
  )
}

/** Ce que dit, au lecteur d'écran, une étiquette qui mène à son opération : posé une fois, sans se voir. */
export function CorrectHint({ id }: { id: string }) {
  return (
    <span id={id} hidden>
      {texts.correctHint}
    </span>
  )
}

/**
 * « estimé », puis l'étiquette d'une opération, cochée une fois validée ; « À toi de dire » quand Popote ne la devine pas, « À Léa de
 * dire » sur le compte de Léa (`holder`), que je ne range pas. Avec `hint` (l'identifiant d'un `CorrectHint`), elle mène à son
 * opération dans « À ranger », ses choix ouverts, pour la corriger (§ 8).
 */
export function OperationLabel({ operation, hint, holder = null }: { operation: Operation; hint?: string; holder?: Holder | null }) {
  const pill = classes('pastille px-2.75 py-1.25 text-note font-extrabold', operation.label === null ? 'bg-tomate-pale' : 'bg-papier')
  const content = (
    <>
      {operation.label !== null ? labelText(operation.label) : holder === null ? texts.label.unknown : texts.label.unknownFor(holder.name)}
      {operation.status === 'validated' && (
        <>
          <Coche className="ml-1 size-4" />
          <span className="sr-seul"> {texts.validated}</span>
        </>
      )}
    </>
  )
  return (
    <>
      {operation.estimated && (
        <Badge tone="lilas" className="px-2 py-0.5">
          {texts.label.estimated}
        </Badge>
      )}{' '}
      {hint === undefined ? (
        <span className={pill}>{content}</span>
      ) : (
        <Link
          to="/budget/operations"
          search={{ operation: operation.id }}
          aria-describedby={hint}
          // La zone d'appui dépasse le dessin : 44 px de haut au moins.
          className={classes(pill, "relative text-encre no-underline not-focus-visible:shadow-dur-petit after:absolute after:inset-x-0 after:-inset-y-2 after:content-['']")}
        >
          {content}
        </Link>
      )}
    </>
  )
}

const columnsWith = (hint: string | undefined, holder: Holder | null, month: string): readonly TableColumn<Operation>[] => [
  { header: texts.table.day, cell: (operation) => formatOperationDay(operation.date, operation.counted_month, month), className: 'whitespace-nowrap texte-doux' },
  { header: texts.table.bankLabel, cell: (operation) => operation.bank_label, className: 'wrap-anywhere text-pastille font-extrabold tracking-wide' },
  { header: texts.table.label, cell: (operation) => <OperationLabel operation={operation} hint={hint} holder={holder} /> },
  {
    header: texts.table.amount,
    // Le contrat signe le montant ; le sens le redit, et c'est lui qui s'écrit.
    cell: (operation) => <SignedAmount cents={Math.abs(operation.amount.amount_cents)} direction={operation.direction} />,
    end: true,
  },
]

/**
 * Les dernières opérations en tableau, sur PC (spec du monde Budget, § 14) : jour, libellé, étiquette, montant, et l'avatar du
 * titulaire en première colonne quand le compte est celui de l'autre. On range dans « À ranger » : `correctable`, chaque étiquette y
 * mène ; jamais sur le compte de l'autre, qui ne se range pas ici. Le libellé de la banque s'écrit tel quel, du texte, jamais du HTML.
 */
export function OperationsTable({
  operations,
  month,
  holder = null,
  correctable = false,
}: {
  operations: readonly Operation[]
  /** Le mois du budget : une opération d'un autre mois dit le sien. */
  month: string
  holder?: Holder | null
  correctable?: boolean
}) {
  const hintId = useId()
  const columns = columnsWith(correctable ? hintId : undefined, holder, month)
  const shown = holder === null ? columns : [{ header: texts.table.holder, cell: () => <HolderAvatar holder={holder} />, headerHidden: true }, ...columns]
  return (
    <>
      <Table label={texts.latestHeading} columns={shown} rows={operations} rowKey={(operation) => operation.id} />
      {correctable && <CorrectHint id={hintId} />}
    </>
  )
}
