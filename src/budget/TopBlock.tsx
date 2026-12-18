import { useEffect, useId, useRef } from 'react'
import { isJointConnected, type BudgetState } from '../api/ressources/budget'
import { budget as texts } from '../textes/budget'
import { Block } from '../ui/Block'
import { classes } from '../ui/classes'
import { FlecheRonde } from '../ui/icones'
import { formatAmount } from './amount'
import { formatFirstDay, formatMonth, formatReadAt, nextMonth } from './calendar'
import { nameOf } from './phrases'
import { StrongPhrase } from './StrongPhrase'
import { canRefresh, refreshLine, useRefresh } from './useRefresh'

type ToFinish = NonNullable<BudgetState['to_finish']>

const partsList = new Intl.ListFormat('fr', { type: 'conjunction' })
const NAMED_KEPT = 2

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
    <Block as="section" aria-labelledby={headingId} className={classes('grid grid-cols-[1fr_auto] gap-x-2 px-4 pt-2.75 pb-3', negative ? 'bg-tomate-pale' : 'bg-jaune-pale')}>
      {negative && block.amount ? (
        <h2 id={headingId} ref={headingRef} tabIndex={-1} data-focus-arrivee={focusOnArrival || undefined} className="col-start-1 row-start-1 text-texte">
          <StrongPhrase phrase={texts.top.shortfall(formatAmount(Math.abs(block.amount.amount_cents)), month)} />
        </h2>
      ) : (
        <>
          <h2 id={headingId} ref={headingRef} tabIndex={-1} data-focus-arrivee={focusOnArrival || undefined} className="col-start-1 row-start-1 text-libelle">
            {heading(block, month)}
          </h2>
          {block.amount && <p className="titre col-span-2 text-titre-l leading-none">{formatAmount(block.amount.amount_cents)}</p>}
        </>
      )}
      <Details state={state} block={block} />
      {/* Après les chiffres dans l'ordre de lecture ; posée en haut à droite à l'œil, à côté du titre qui passe à la ligne plutôt que
          de passer dessous, quelle que soit la longueur de « Lu le 30 sept., 21 h 45 ». */}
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
  return <p className="col-span-2 mt-1 text-pastille texte-doux">{lines.join(' ')}</p>
}

function detailLines(state: BudgetState, block: ToFinish): string[] {
  const partner = nameOf(state.partner)
  switch (block.mode) {
    case 'not_started':
      return [isJointConnected(state.bank) ? texts.top.beforeStart : texts.top.beforeStartWithoutBank]
    case 'whole_month':
      return [texts.top.chargesCovered, ...setAsideLine(state)]
    case 'on_account':
      return [noteLine(block, partner, formatMonth(state.month)), ...setAsideLine(state)].filter((line) => line !== null)
    case 'finish': {
      const lines: string[] = []
      if (block.state === 'no_balance_yet') lines.push(texts.top.noBalanceYet)
      if (block.state === 'ok' && block.per_day) lines.push(texts.top.perDay(formatAmount(block.per_day.amount_cents)))
      if (block.balance) {
        const balance = formatAmount(block.balance.amount_cents)
        const parts = setAsideParts(state, block)
        lines.push(block.state === 'negative' && parts !== null ? texts.top.balanceShort(balance, parts) : texts.top.balance(balance, parts))
      }
      // « S'il manque encore un virement, sa dernière phrase le dit » (§ 6).
      const missing = noteLine(block, partner, formatMonth(state.month))
      if (missing) lines.push(missing)
      return lines
    }
  }
}

function noteLine(block: ToFinish, partner: string, month: string): string | null {
  switch (block.note) {
    case 'awaiting_both_transfers':
      return block.mode === 'finish' ? texts.top.missingBothTransfers(month) : texts.top.awaitingBothTransfers(month)
    case 'missing_other_transfer':
      return texts.top.missingOtherTransfer(partner)
    case 'other_paid_missing_mine':
      return texts.top.otherPaidMissingMine(partner)
    case 'both_received_covered':
    case null:
      return null
  }
}

/**
 * « 80 € gardés pour « Copropriété » et 60 € à décider » : chaque somme mise de côté, telle que l'API la rend, sans en additionner
 * aucune. La spec nomme une ou deux charges gardées ; au-delà, la phrase ne se lirait plus d'un coup d'œil : elles se disent par le
 * total de l'API.
 */
function setAsideParts(state: BudgetState, block: ToFinish): string | null {
  const kept = block.reserved.items.filter((item) => item.amount.amount_cents > 0)
  const parts = [
    ...(kept.length > NAMED_KEPT
      ? [texts.top.keptForCharges(formatAmount(block.reserved.total.amount_cents), kept.length)]
      : kept.map((item) => texts.top.keptFor(formatAmount(item.amount.amount_cents), item.label))),
    ...(block.cushion.amount_cents > 0 ? [texts.top.cushion(formatAmount(block.cushion.amount_cents))] : []),
    ...setAsideSums(state),
  ]
  return parts.length === 0 ? null : partsList.format(parts)
}

/**
 * « Mis de côté : 60 € à décider. » : la variante de début de mois ne dit pas le solde, mais l'argent mis de côté reste sur le compte
 * et se dit au bloc du haut (§ 10).
 */
function setAsideLine(state: BudgetState): string[] {
  const sums = setAsideSums(state)
  return sums.length === 0 ? [] : [texts.top.setAside(partsList.format(sums))]
}

function setAsideSums(state: BudgetState): string[] {
  const setAside = state.set_aside
  return [
    ...(setAside.leftover_to_decide.amount_cents > 0 ? [texts.top.toDecide(formatAmount(setAside.leftover_to_decide.amount_cents))] : []),
    ...(setAside.to_take.amount_cents > 0 ? [texts.top.toTake(formatAmount(setAside.to_take.amount_cents))] : []),
    ...(setAside.to_deduct.amount_cents > 0 ? [texts.top.toDeduct(formatAmount(setAside.to_deduct.amount_cents))] : []),
    ...(setAside.prepaid_transfers.amount_cents > 0
      ? [texts.top.prepaid(formatAmount(setAside.prepaid_transfers.amount_cents), formatMonth(nextMonth(state.month)))]
      : []),
  ]
}

/**
 * « Lu à 21 h » : seulement quand une banque a été lue. En rouge clair quand la lecture date ou que la banque ne répond pas. Quand
 * l'accès permet de relire, c'est le bouton « Actualiser » (§ 11.3), comme dans le prototype.
 */
function ReadAt({ state, block }: { state: BudgetState; block: ToFinish }) {
  if (block.read_state === 'none' || block.read_at === null) return null
  const read = formatReadAt(block.read_at, state.today)
  const text =
    read.day === 'today' ? texts.top.readToday(read.time) : read.day === 'yesterday' ? texts.top.readYesterday(read.time) : texts.top.readOn(read.day, read.time)
  const old = block.read_state === 'stale' || state.bank.state === 'unreachable'
  const background = old ? 'bg-tomate-pale' : 'bg-papier'
  // Les marges négatives posent la pastille à 10 px du haut et du bord, comme le prototype, sans pousser le montant vers le bas.
  if (!canRefresh(state.bank)) return <p className={classes('pastille col-start-2 row-start-1 -mt-px -mr-1.5 -mb-4 self-start', background)}>{text}</p>
  return <Refresh read={text} background={background} />
}

/** Le bouton, et sous les chiffres la ligne qui dit ce que la demande a donné : toujours posée, pour que chaque changement s'annonce. */
function Refresh({ read, background }: { read: string; background: string }) {
  const { refresh, busy, paused, outcome } = useRefresh()
  return (
    <>
      {/* La cible fait 44 px (`.lien`, `--cible`) autour du « Lu » du prototype, qui en fait 32 : ses marges posent la pastille
          où est celle sans bouton. Pas `.pastille` (jamais cliquable) ni `.bouton`. */}
      <button
        type="button"
        aria-label={texts.top.refresh.name(read)}
        aria-busy={busy || undefined}
        aria-disabled={busy || paused || undefined}
        onClick={refresh}
        className="lien col-start-2 row-start-1 -mt-1.75 -mr-3 -mb-5 inline-flex items-center self-start no-underline aria-disabled:cursor-not-allowed"
      >
        <span className={classes('inline-flex h-8 items-center gap-1.25 rounded-full border-[length:var(--trait-fin)] border-encre px-2.5 text-pastille', background)}>
          {read}
          <FlecheRonde className={classes('size-3.5', busy && 'motion-safe:animate-[tourne_0.7s_linear_infinite]')} />
        </span>
      </button>
      <output className="col-span-2 block text-note">{busy ? texts.top.refresh.reading : outcome && refreshLine(outcome)}</output>
    </>
  )
}
