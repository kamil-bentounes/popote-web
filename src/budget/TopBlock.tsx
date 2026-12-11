import { useEffect, useId, useRef } from 'react'
import type { BudgetState } from '../api/ressources/budget'
import { budget as texts } from '../textes/budget'
import { Block } from '../ui/Block'
import { classes } from '../ui/classes'
import { formatAmount } from './amount'
import { formatFirstDay, formatMonth, formatReadAt, nextMonth } from './calendar'
import { nameOf } from './phrases'
import { StrongPhrase } from './StrongPhrase'

type ToFinish = NonNullable<BudgetState['to_finish']>

const partsList = new Intl.ListFormat('fr', { type: 'conjunction' })

/** Le bloc du haut (spec du monde Budget, § 6) : « Pour finir novembre » et ses variantes, tels que l'API les rend. */
export function TopBlock({ state, block, focusOnArrival = false }: { state: BudgetState; block: ToFinish; focusOnArrival?: boolean }) {
  const headingId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Le titre dit ce que le rangement a changé : la racine lui donne le focus à l'arrivée ; s'il arrive après elle, il le prend.
  useEffect(() => {
    if (focusOnArrival) headingRef.current?.focus()
  }, [focusOnArrival])
  const month = formatMonth(state.month)
  const negative = block.mode === 'finish' && block.state === 'negative'
  return (
    <Block as="section" aria-labelledby={headingId} className={classes('relative px-4 pt-2.75 pb-3', negative ? 'bg-tomate-pale' : 'bg-jaune-pale')}>
      {negative && block.amount ? (
        <h2 id={headingId} ref={headingRef} tabIndex={-1} data-focus-arrivee={focusOnArrival || undefined} className="pr-28 text-texte">
          <StrongPhrase phrase={texts.top.shortfall(formatAmount(Math.abs(block.amount.amount_cents)), month)} />
        </h2>
      ) : (
        <>
          <h2 id={headingId} ref={headingRef} tabIndex={-1} data-focus-arrivee={focusOnArrival || undefined} className="pr-28 text-libelle">
            {heading(block, month)}
          </h2>
          {block.amount && <p className="titre text-titre-l leading-none">{formatAmount(block.amount.amount_cents)}</p>}
        </>
      )}
      <Details state={state} block={block} />
      {/* Après les chiffres dans l'ordre de lecture ; posée en haut à droite à l'œil. */}
      <ReadAt state={state} block={block} />
    </Block>
  )
}

function heading(block: ToFinish, month: string): string {
  switch (block.mode) {
    case 'not_started':
      return block.starts_on === null ? texts.tile.notStartedSoon : texts.top.startsOn(formatFirstDay(block.starts_on))
    case 'on_account':
      return texts.top.onAccount
    case 'whole_month':
      return texts.top.wholeMonth(month)
    case 'finish':
      return texts.top.toFinish(month)
  }
}

function Details({ state, block }: { state: BudgetState; block: ToFinish }) {
  const lines = detailLines(state, block)
  if (lines.length === 0) return null
  return <p className="mt-1 text-pastille texte-doux">{lines.join(' ')}</p>
}

function detailLines(state: BudgetState, block: ToFinish): string[] {
  const partner = nameOf(state.partner)
  switch (block.mode) {
    case 'not_started':
      return [texts.top.beforeStart]
    case 'whole_month':
      return [texts.top.chargesCovered]
    case 'on_account':
      return [noteLine(block.note, partner, formatMonth(state.month))].filter((line) => line !== null)
    case 'finish': {
      const lines: string[] = []
      if (block.state === 'no_balance_yet') lines.push(texts.top.noBalanceYet)
      if (block.state === 'ok' && block.per_day) lines.push(texts.top.perDay(formatAmount(block.per_day.amount_cents)))
      if (block.balance) lines.push(texts.top.balance(formatAmount(block.balance.amount_cents), setAsideParts(state, block)))
      return lines
    }
  }
}

function noteLine(note: ToFinish['note'], partner: string, month: string): string | null {
  switch (note) {
    case 'awaiting_both_transfers':
      return texts.top.awaitingBothTransfers(month)
    case 'missing_other_transfer':
      return texts.top.missingOtherTransfer(partner)
    case 'other_paid_missing_mine':
      return texts.top.otherPaidMissingMine(partner)
    case 'both_received_covered':
    case null:
      return null
  }
}

/** « 80 € gardés pour « Copropriété » et 60 € à décider » : chaque somme mise de côté, telle que l'API la rend, sans en additionner aucune. */
function setAsideParts(state: BudgetState, block: ToFinish): string | null {
  const setAside = state.set_aside
  const parts = [
    ...block.reserved.items.filter((item) => item.amount.amount_cents > 0).map((item) => texts.top.keptFor(formatAmount(item.amount.amount_cents), item.label)),
    ...(block.cushion.amount_cents > 0 ? [texts.top.cushion(formatAmount(block.cushion.amount_cents))] : []),
    ...(setAside.leftover_to_decide.amount_cents > 0 ? [texts.top.toDecide(formatAmount(setAside.leftover_to_decide.amount_cents))] : []),
    ...(setAside.to_take.amount_cents > 0 ? [texts.top.toTake(formatAmount(setAside.to_take.amount_cents))] : []),
    ...(setAside.to_deduct.amount_cents > 0 ? [texts.top.toDeduct(formatAmount(setAside.to_deduct.amount_cents))] : []),
    ...(setAside.prepaid_transfers.amount_cents > 0
      ? [texts.top.prepaid(formatAmount(setAside.prepaid_transfers.amount_cents), formatMonth(nextMonth(state.month)))]
      : []),
  ]
  return parts.length === 0 ? null : partsList.format(parts)
}

/** « Lu à 21 h » : seulement quand une banque a été lue. En rouge clair quand la lecture date ou que la banque ne répond pas. */
function ReadAt({ state, block }: { state: BudgetState; block: ToFinish }) {
  if (block.read_state === 'none' || block.read_at === null) return null
  const read = formatReadAt(block.read_at, state.today)
  const text =
    read.day === 'today' ? texts.top.readToday(read.time) : read.day === 'yesterday' ? texts.top.readYesterday(read.time) : texts.top.readOn(read.day, read.time)
  const old = block.read_state === 'stale' || state.bank.state === 'unreachable'
  return <p className={classes('pastille absolute top-2.5 right-2.5', old ? 'bg-tomate-pale' : 'bg-papier')}>{text}</p>
}
