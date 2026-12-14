import type { Operation } from '../../api/ressources/budget-operations'
import { operations as texts } from '../../textes/budget-operations'
import { budgetPersonal } from '../../textes/budget-personal'
import { Avatar } from '../../ui/Avatar'
import { Badge } from '../../ui/Badge'
import { classes } from '../../ui/classes'
import { Coche } from '../../ui/icones'
import { Table, type TableColumn } from '../../ui/Table'
import { formatOperationDay } from '../calendar'
import { labelText } from './labels'
import { SignedAmount } from './OperationRow'

/** L'avatar du titulaire d'un compte perso, tel qu'il ouvre chacune de ses lignes. */
export function HolderAvatar({ holder }: { holder: string }) {
  return (
    <Avatar
      name={budgetPersonal.accountOf(holder)}
      letter={holder.charAt(0).toUpperCase()}
      tone="menthe"
      className="size-7 shrink-0 rounded-[10px] text-note shadow-none"
    />
  )
}

/** « estimé », puis l'étiquette d'une opération, cochée une fois validée ; « À toi de dire » quand Popote ne la devine pas. */
export function OperationLabel({ operation }: { operation: Operation }) {
  return (
    <>
      {operation.estimated && (
        <Badge tone="lilas" className="px-2 py-0.5">
          {texts.label.estimated}
        </Badge>
      )}{' '}
      <span className={classes('pastille px-2.75 py-1.25 text-note font-extrabold', operation.label === null ? 'bg-tomate-pale' : 'bg-papier')}>
        {operation.label === null ? texts.label.unknown : labelText(operation.label)}
        {operation.status === 'validated' && (
          <>
            <Coche className="ml-1 size-4" />
            <span className="sr-seul"> {texts.validated}</span>
          </>
        )}
      </span>
    </>
  )
}

const columns: readonly TableColumn<Operation>[] = [
  { header: texts.table.day, cell: (operation) => formatOperationDay(operation.date, operation.counted_month), className: 'whitespace-nowrap texte-doux' },
  { header: texts.table.bankLabel, cell: (operation) => operation.bank_label, className: 'break-all text-pastille font-extrabold tracking-wide' },
  { header: texts.table.label, cell: (operation) => <OperationLabel operation={operation} /> },
  {
    header: texts.table.amount,
    // Le contrat signe le montant ; le sens le redit, et c'est lui qui s'écrit.
    cell: (operation) => <SignedAmount cents={Math.abs(operation.amount.amount_cents)} direction={operation.direction} />,
    end: true,
  },
]

/**
 * Les dernières opérations en tableau, sur PC (spec du monde Budget, § 14) : jour, libellé, étiquette, montant, et l'avatar du
 * titulaire en première colonne quand le compte est celui de l'autre. En lecture : on range dans « À ranger ». Le libellé de la
 * banque s'écrit tel quel, du texte, jamais du HTML.
 */
export function OperationsTable({ operations, holder = null }: { operations: readonly Operation[]; holder?: string | null }) {
  const shown = holder === null ? columns : [{ header: texts.table.holder, cell: () => <HolderAvatar holder={holder} />, headerHidden: true }, ...columns]
  return <Table label={texts.latestHeading} columns={shown} rows={operations} rowKey={(operation) => operation.id} />
}
