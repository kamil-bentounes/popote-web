import { Link } from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import type { BudgetState, BudgetTransfer } from '../api/ressources/budget'
import { budget, type Phrase } from '../textes/budget'
import { budgetTransfer as texts } from '../textes/budget-transfer'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import { formatAmount } from './amount'
import { StrongPhrase } from './StrongPhrase'
import type { BudgetWrites, Failure } from './useBudgetWrites'
import type { PendingProposal } from './usePendingProposal'

// Le virement du mois et l'accès à la banque dans la bulle (spec du monde Budget, § 7, § 11.4 et § 12.1) : le bouton que la
// situation de l'API appelle, et ce que la bulle dit après. Aucun montant n'est calculé ici : ils viennent tous de B1.

const all = (state: BudgetState) => [...state.late_transfers, ...state.transfers, ...state.next_transfers]
const shown = (state: BudgetState) => (state.transfers_focus === 'next' ? state.next_transfers : state.transfers)

type Recorded = BudgetTransfer & { id: string; version: number }

/**
 * Le virement de la bulle (son mois, sinon le mois en cours), s'il est noté (une prévision n'a ni identifiant ni version) et dans l'un
 * des états voulus : sinon, aucun bouton.
 */
function transferFor(state: BudgetState, me: boolean, states: readonly BudgetTransfer['state'][]): Recorded | undefined {
  const month = state.bubble?.month ?? state.month
  return all(state).find(
    (transfer): transfer is Recorded =>
      transfer.id !== null && transfer.version !== null && transfer.person.is_me === me && transfer.month === month && states.includes(transfer.state),
  )
}

/** « Le mois est payé ! » : les deux virements reçus, au début du mois. La somme est celle que l'API met sur le compte. */
function monthPaid(state: BudgetState): Phrase | null {
  const block = state.to_finish
  if (state.bubble?.situation !== 'all_sorted' || !state.month_paid || block === null || block.amount === null) return null
  if (block.mode !== 'whole_month' && block.mode !== 'on_account') return null
  return texts.monthPaid(formatAmount(block.amount.amount_cents))
}

/** Comme l'API (`409 virement_deja_annonce`) : pas de rappel pour un virement annoncé, même reçu en partie depuis. */
function reminderTarget(state: BudgetState) {
  if (state.bubble?.situation !== 'transfer_received_other_pending') return undefined
  const partner = transferFor(state, false, ['to_pay', 'late', 'partly_received'])
  return partner?.announced_at === null ? partner : undefined
}

/** Le rappel du jour (un seul, § 7) : celui que cet écran vient d'envoyer, ou un parti avant (page rechargée, autre appareil). */
function reminderSaid(transfer: Recorded, writes: BudgetWrites): Phrase | null {
  if (writes.reminded(transfer.id)) return texts.reminded
  return transfer.reminded_today ? texts.remindedToday : null
}

/** La bulle de l'écran Budget : la phrase de l'API (ou ce qu'une écriture vient de faire), ses boutons, la ligne d'une écriture. */
/**
 * `question` (une avance à confirmer, puis la réponse) prend la place de la phrase, de son lien et de ses boutons. `proposal` : la
 * proposition à laquelle la bulle fait répondre, à lire avant de pouvoir y répondre.
 */
export function BudgetBubble({
  state,
  phrase,
  loading,
  writes,
  proposal,
  question,
}: {
  state: BudgetState | undefined
  phrase: Phrase | null
  loading: string
  writes: BudgetWrites
  proposal: PendingProposal
  question?: ReactNode
}) {
  const reminder = state && reminderTarget(state)
  const said = state === undefined ? null : ((reminder && reminderSaid(reminder, writes)) ?? monthPaid(state) ?? phrase)
  useFocusAfterWrite(writes, state)
  return (
    <div className="bulle min-w-0 flex-auto text-texte">
      <output tabIndex={-1} data-budget-bubble className="block">
        {state === undefined ? loading : (question ?? (said && <StrongPhrase phrase={said} />))}
        {question === undefined && state?.bubble?.situation === 'to_sort' && (
          <>
            {' '}
            <Link to="/budget/operations" className="lien font-extrabold">
              {budget.bubble.see}
            </Link>
          </>
        )}
      </output>
      {state && question === undefined && <BubbleActions state={state} writes={writes} proposal={proposal} />}
      <WriteLine writes={writes} failure={writes.failure?.write.kind === 'claim' ? null : writes.failure} />
    </div>
  )
}

function BubbleActions({ state, writes, proposal }: { state: BudgetState; writes: BudgetWrites; proposal: PendingProposal }) {
  switch (state.bubble?.situation) {
    case 'transfer_due': {
      const mine = transferFor(state, true, ['to_pay', 'late'])
      return mine ? <Action writes={writes} wish={{ kind: 'declare', transferId: mine.id, transferVersion: mine.version }} variant="jaune" label={texts.done} /> : null
    }
    case 'transfer_announced': {
      const mine = transferFor(state, true, ['announced'])
      return mine ? <Action writes={writes} wish={{ kind: 'retract', transferId: mine.id, transferVersion: mine.version }} variant="blanc" label={texts.notYet} /> : null
    }
    case 'transfer_received_other_pending': {
      const partner = reminderTarget(state)
      return partner && reminderSaid(partner, writes) === null ? <Action writes={writes} wish={{ kind: 'remind', transferId: partner.id }} variant="blanc" label={texts.remind} /> : null
    }
    case 'share_to_confirm':
      if (state.my_share?.state !== 'to_confirm') return null
      // Le détail (son revenu, à corriger ; les charges à deux ; la règle) est déjà l'écran des réglages : le lien y mène (§ 12.1).
      return (
        <>
          <Action writes={writes} wish={{ kind: 'accept' }} variant="jaune" label={texts.agree} />
          <Link to="/budget/reglages" className="lien mt-2 block text-center font-extrabold">
            {texts.seeDetail}
          </Link>
        </>
      )
    case 'plan_change_to_answer': {
      const pending = state.pending_for_me.proposal
      if (pending === null || proposal.status === 'reading') return null
      if (proposal.status === 'failed') return <UnreadProposal retry={proposal.retry} />
      return (
        <span className="flex gap-2">
          <Action writes={writes} wish={{ kind: 'answer', proposalId: pending.id, answer: 'accept' }} variant="jaune" label={texts.agree} />
          <Action writes={writes} wish={{ kind: 'answer', proposalId: pending.id, answer: 'refuse' }} variant="blanc" label={texts.refuse} />
        </span>
      )
    }
    case 'proposal_refused': {
      const refused = state.bubble.proposal_id
      return refused === null ? null : <Action writes={writes} wish={{ kind: 'acknowledge', proposalId: refused }} variant="blanc" label={texts.understood} />
    }
    case 'bank_access_expiring':
    case 'bank_access_stopped':
      return <BankAccessAction bank={state.bank} />
    default:
      return null
  }
}

function UnreadProposal({ retry }: { retry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <output className="text-note">{budget.bubble.proposalUnread}</output>
      <Button variant="jaune" size="petit" onClick={retry}>
        {texts.write.retry}
      </Button>
    </div>
  )
}

/** L'accès qui s'arrête (§ 11.2, § 11.4) : celui qui l'a donné le renouvelle ; l'autre membre peut le reprendre, quand l'API le permet. */
function BankAccessAction({ bank }: { bank: BudgetState['bank'] }) {
  if (bank.granted_by?.is_me) {
    return (
      <Link to="/budget/banque/renouveler" className="bouton bouton--jaune bouton--petit mt-2 w-full">
        {budget.renew}
      </Link>
    )
  }
  if (!bank.can_take_over) return null
  return (
    <Link to="/budget/banque/reprendre" className="bouton bouton--blanc bouton--petit mt-2 w-full">
      {budget.takeOver}
    </Link>
  )
}

type Wish = Parameters<BudgetWrites['write']>[0]

// Un bouton par demande (`key`) : quand la bulle change de bouton (« C'est fait » devient « Pas encore fait »), le second appui d'un
// double appui tombe sur l'ancien, déjà retiré, et ne défait pas ce que le premier vient de faire.
function Action(props: { writes: BudgetWrites; wish: Wish; variant: 'jaune' | 'blanc'; label: ReactNode }) {
  return <ActionButton key={JSON.stringify(props.wish)} {...props} />
}

function ActionButton({ writes, wish, variant, label }: { writes: BudgetWrites; wish: Wish; variant: 'jaune' | 'blanc'; label: ReactNode }) {
  return (
    <Button variant={variant} size="petit" className="mt-2 w-full" busy={writes.busy(wish)} onClick={() => writes.write(wish)}>
      {label}
    </Button>
  )
}

const LINE_TEXTS = {
  checking: texts.write.checking,
  uncertain: texts.write.uncertain,
  unverified: texts.write.uncertain,
  refused: texts.write.refused,
  stale: texts.write.stale,
  closed: texts.write.closed,
  proposed: texts.write.proposed,
} satisfies Record<Failure['status'], string>

// Périmé, l'accord au budget posé (`accept`) vise le budget ; toute autre écriture, un virement.
const lineText = ({ status, write }: Failure) => (status === 'stale' && write.kind === 'accept' ? texts.write.planStale : LINE_TEXTS[status])

/** La petite ligne d'une écriture (§ 18) : toujours posée, pour que chaque changement s'annonce. */
function WriteLine({ writes, failure }: { writes: BudgetWrites; failure: Failure | null }) {
  // Hors ligne, l'attente du réseau passe avant tout le reste : rejouer n'y changerait rien.
  const line = writes.pending ? null : failure
  const status = line?.status
  // Un seul bouton, de « Vérifier » à « Réessayer » en passant par la relecture : le même nœud garde le focus du geste.
  const retrying = status === 'uncertain' || status === 'refused'
  const verifying = status === 'unverified' || status === 'checking'
  return (
    // Écrite, elle s'écarte du bouton au-dessus et de son ombre dure ; vide, elle ne pousse rien.
    <div data-write-line className={classes('flex flex-wrap items-center gap-x-2', (writes.pending || line !== null) && 'mt-2')}>
      <output className="text-note">{writes.pending ? texts.write.pending : line && lineText(line)}</output>
      {line && (retrying || verifying) && (
        <Button variant="jaune" size="petit" busy={status === 'checking'} onClick={() => (retrying ? writes.retry(line) : writes.verify(line))}>
          {retrying ? texts.write.retry : texts.write.verify}
        </Button>
      )}
    </div>
  )
}

/**
 * « Un virement de 532 € est arrivé. C'est le tien ? » : deux virements du même montant, un crédit que rien ne départage (§ 7).
 * L'API n'attribue que sur des réponses qui s'accordent ; la question porte sur le premier crédit auquel la personne n'a pas répondu.
 */
export function TieQuestion({ state, writes }: { state: BudgetState; writes: BudgetWrites }) {
  const mine = shown(state).find((transfer): transfer is BudgetTransfer & { id: string } => transfer.person.is_me && transfer.state === 'tied' && transfer.id !== null)
  const credit = mine?.tied_credits.find((candidate) => candidate.my_answer === null)
  if (mine === undefined || credit === undefined) return null
  const failure = writes.failure?.write.kind === 'claim' ? writes.failure : null
  const answer = (seatId: string | null) => ({ kind: 'claim' as const, transferId: mine.id, operationId: credit.operation_id, seatId })
  // Le crédit n'est lié qu'aux virements dont il solde le reste dû (`budget_virement_du_montant`) : reçu en partie, mon virement
  // entier n'est pas ce qui est arrivé.
  const credited = mine.amount.amount_cents - mine.received.amount_cents
  return (
    // Un `fieldset` : la question nomme ses deux réponses. La légende flotte pour rester dans le bloc, pas sur sa bordure.
    <fieldset className="bloc px-3 py-2.5">
      <legend className="float-left w-full">
        <StrongPhrase phrase={texts.tie(formatAmount(credited))} />
      </legend>
      <span className="clear-both flex gap-2">
        <Action writes={writes} wish={answer(mine.seat_id)} variant="jaune" label={texts.tieMine} />
        <Action writes={writes} wish={answer(null)} variant="blanc" label={texts.tieNotMine} />
      </span>
      <WriteLine writes={writes} failure={failure} />
    </fieldset>
  )
}

/** Une écriture notée : le focus va à la ligne du virement de la personne, ou à la bulle qui dit ce qui a changé (§ 18). */
function useFocusAfterWrite(writes: BudgetWrites, state: BudgetState | undefined) {
  const { focus, focused } = writes
  useEffect(() => {
    if (focus === null || state === undefined) return
    const element =
      focus.kind === 'bubble' ? document.querySelector<HTMLElement>('[data-budget-bubble]') : document.querySelector<HTMLElement>(`[data-transfer-id="${CSS.escape(focus.id)}"]`)
    element?.focus()
    focused()
  }, [focus, focused, state])
}
