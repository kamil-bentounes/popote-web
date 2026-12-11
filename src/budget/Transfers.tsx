import { useId } from 'react'
import type { BudgetState, BudgetTransfer } from '../api/ressources/budget'
import { budget as texts } from '../textes/budget'
import { Avatar } from '../ui/Avatar'
import { Badge } from '../ui/Badge'
import { Block } from '../ui/Block'
import { Coche } from '../ui/icones'
import { formatAmount } from './amount'
import { dayOfMonth, formatMonth } from './calendar'
import { nameOf } from './phrases'

/**
 * Les deux virements, le mien d'abord (l'API les trie). Dès le jour de préparation, l'API montre ceux du mois suivant
 * (`transfers_focus`) : leur libellé dit alors le mois (« Ton virement de décembre »).
 */
export function Transfers({ state }: { state: BudgetState }) {
  const headingId = useId()
  const list = state.transfers_focus === 'next' ? state.next_transfers : state.transfers
  if (list.length === 0) return null
  return (
    <Block as="section" aria-labelledby={headingId} className="p-0">
      <h2 id={headingId} className="sr-seul">
        {texts.transfers.heading}
      </h2>
      <ul className="grid grid-flow-col auto-cols-fr divide-x-[3px] divide-encre">
        {list.map((transfer) => (
          <TransferRow key={transfer.id ?? `${transfer.month}-${transfer.person.is_me ? 'me' : 'partner'}`} transfer={transfer} currentMonth={state.month} />
        ))}
      </ul>
    </Block>
  )
}

function TransferRow({ transfer, currentMonth }: { transfer: BudgetTransfer; currentMonth: string }) {
  const name = nameOf(transfer.person)
  return (
    // Le focus y revient après « C'est fait », « Pas encore fait », « Lui rappeler » (spec du monde Budget, § 18).
    <li tabIndex={-1} data-transfer-id={transfer.id ?? undefined} className="flex min-w-0 items-center gap-2 px-2.5 py-2">
      <Avatar name={name} letter={name.charAt(0)} tone={transfer.person.is_me ? 'jaune' : 'menthe'} className="size-9.5 shrink-0 rounded-[13px] text-champ shadow-none" />
      <div className="min-w-0 flex-auto">
        <p className="text-pastille texte-doux">{label(transfer, name, currentMonth)}</p>
        <p className="titre text-titre-s leading-tight">{formatAmount(transfer.amount.amount_cents)}</p>
        <TransferStatus transfer={transfer} />
      </div>
    </li>
  )
}

function label(transfer: BudgetTransfer, name: string, currentMonth: string): string {
  const otherMonth = transfer.month === currentMonth ? null : formatMonth(transfer.month)
  const written = transfer.person.is_me
    ? otherMonth === null ? texts.transfers.mine : texts.transfers.mineOf(otherMonth)
    : otherMonth === null ? name : texts.transfers.partnerOf(name, otherMonth)
  return transfer.forecast ? `${written}, ${texts.transfers.forecast}` : written
}

function TransferStatus({ transfer }: { transfer: BudgetTransfer }) {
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
