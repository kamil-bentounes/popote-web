import { useId } from 'react'
import { isJointConnected, type BudgetState, type BudgetTransfer } from '../api/ressources/budget'
import { budget as texts } from '../textes/budget'
import { Avatar } from '../ui/Avatar'
import { Badge } from '../ui/Badge'
import { Block } from '../ui/Block'
import { Coche } from '../ui/icones'
import { toneAmong } from '../ui/memberTone'
import { formatAmount } from './amount'
import { dayOfMonth, formatMonth } from './calendar'
import { nameOf } from './phrases'

/**
 * Les deux virements, le mien d'abord (l'API les trie). Dès le jour de préparation, l'API montre ceux du mois suivant
 * (`transfers_focus`) : chaque libellé dit alors son mois (« Ton virement de décembre »). Au-dessus, une rangée par mois, ceux
 * des mois passés pas arrivés, qui restent dus (§ 4) ; dès le jour de préparation, ceux du mois qui finit les rejoignent. Dessous,
 * ce qu'une charge posée en cours de cycle leur ajoute, faute de tout son gardé à sa première échéance (spec du monde Budget, § 4,
 * « Gardé pour plus tard »).
 */
export function Transfers({ state }: { state: BudgetState }) {
  const headingId = useId()
  const preparing = state.transfers_focus === 'next'
  const withBank = isJointConnected(state.bank)
  const list = preparing ? state.next_transfers : state.transfers
  const late = preparing ? [...state.late_transfers, ...state.transfers.filter((transfer) => stillDue(transfer, withBank))] : state.late_transfers
  if (list.length === 0 && late.length === 0) return null
  const context = {
    taken: [...late, ...list].map((transfer) => transfer.person.color_slot),
    currentMonth: preparing ? null : state.month,
    withBank,
  }
  // Chaque virement d'un mois porte les mêmes manques, ceux de la charge entière : ils se disent une fois par mois.
  const shortfalls = new Map(
    list.flatMap(({ month, shortfalls }) => shortfalls.map((shortfall) => [`${month} ${shortfall.charge_id}`, { month, ...shortfall }] as const)),
  )
  return (
    <Block as="section" aria-labelledby={headingId} className="p-0">
      <h2 id={headingId} className="sr-seul">
        {texts.transfers.heading}
      </h2>
      {[...byMonth(late)].map(([month, transfers]) => (
        <TransferList key={month} transfers={transfers} {...context} />
      ))}
      <TransferList transfers={list} {...context} />
      {[...shortfalls].map(([key, { month, label, amount }]) => (
        <p key={key} className="border-t-[3px] border-encre px-2.5 py-2 text-pastille">
          {texts.transfers.shortfall(label, formatAmount(amount.amount_cents), formatMonth(month))}
        </p>
      ))}
    </Block>
  )
}

/** Comme les retards de l'API : pas arrivé, en retard, reçu en partie ou, avec la banque, annoncé (sans banque, l'annonce tient lieu de reçu). */
function stillDue(transfer: BudgetTransfer, withBank: boolean): boolean {
  const owed = transfer.received.amount_cents < transfer.amount.amount_cents
  return owed && (transfer.state === 'late' || transfer.state === 'partly_received' || (transfer.state === 'announced' && withBank))
}

function byMonth(transfers: readonly BudgetTransfer[]): Map<string, BudgetTransfer[]> {
  const months = new Map<string, BudgetTransfer[]>()
  for (const transfer of transfers) months.set(transfer.month, [...(months.get(transfer.month) ?? []), transfer])
  return months
}

/** `currentMonth` nul : chaque libellé dit son mois. */
type RowContext = { taken: readonly (number | null)[]; currentMonth: string | null; withBank: boolean }

function TransferList({ transfers, ...context }: { transfers: readonly BudgetTransfer[] } & RowContext) {
  if (transfers.length === 0) return null
  return (
    // Une rangée par mois quand un mois passé reste dû : chacune se sépare de la précédente d'un trait.
    <ul className="grid grid-flow-col auto-cols-fr divide-x-[3px] divide-encre [&+ul]:border-t-[3px] [&+ul]:border-encre">
      {transfers.map((transfer) => (
        <TransferRow key={transfer.id ?? `${transfer.month}-${transfer.person.is_me ? 'me' : 'partner'}`} transfer={transfer} {...context} />
      ))}
    </ul>
  )
}

function TransferRow({ transfer, taken, currentMonth, withBank }: { transfer: BudgetTransfer } & RowContext) {
  const name = nameOf(transfer.person)
  return (
    // Le focus y revient après « C'est fait », « Pas encore fait », « Lui rappeler » (spec du monde Budget, § 18).
    <li tabIndex={-1} data-transfer-id={transfer.id ?? undefined} className="flex min-w-0 items-center gap-2 px-2.5 py-2">
      <Avatar name={name} letter={name.charAt(0)} tone={toneAmong(transfer.person.color_slot, taken)} className="size-9.5 shrink-0 rounded-[13px] text-champ shadow-none" />
      <div className="min-w-0 flex-auto">
        <p className="text-pastille texte-doux">{label(transfer, name, currentMonth)}</p>
        <p className="titre text-titre-s leading-tight">{formatAmount(transfer.amount.amount_cents)}</p>
        <TransferStatus transfer={transfer} withBank={withBank} />
      </div>
    </li>
  )
}

function label(transfer: BudgetTransfer, name: string, currentMonth: string | null): string {
  const otherMonth = transfer.month === currentMonth ? null : formatMonth(transfer.month)
  const written = transfer.person.is_me
    ? otherMonth === null ? texts.transfers.mine : texts.transfers.mineOf(otherMonth)
    : otherMonth === null ? name : texts.transfers.partnerOf(name, otherMonth)
  return transfer.forecast ? `${written}, ${texts.transfers.forecast}` : written
}

function TransferStatus({ transfer, withBank }: { transfer: BudgetTransfer; withBank: boolean }) {
  switch (transfer.state) {
    case 'received':
      return (
        <p className="flex items-center gap-1 text-pastille">
          <Coche />
          {transfer.received_on === null ? texts.transfers.received : texts.transfers.receivedOn(dayOfMonth(transfer.received_on))}
        </p>
      )
    case 'late':
      return <Badge tone="rose">{texts.transfers.late}</Badge>
    case 'partly_received':
      return <p className="text-pastille">{texts.transfers.partlyReceived(formatAmount(transfer.received.amount_cents), formatAmount(transfer.amount.amount_cents))}</p>
    case 'announced':
      if (!withBank) return <p className="text-pastille">{texts.transfers.paid}</p>
      return (
        <p className="text-pastille">
          {transfer.person.is_me && transfer.announced_source !== null && transfer.announced_source !== 'declared'
            ? texts.transfers.announcedSeenOnPersonal
            : texts.transfers.announced}
        </p>
      )
    case 'to_pay':
      return <p className="text-pastille">{texts.transfers.toPay}</p>
    case 'tied':
      return <p className="text-pastille">{texts.transfers.tied}</p>
    case 'to_confirm':
      return <p className="text-pastille">{texts.transfers.toConfirm}</p>
    case 'waiting_for_partner':
      return <p className="text-pastille">{texts.transfers.waitingFor(nameOf(transfer.person))}</p>
  }
}
