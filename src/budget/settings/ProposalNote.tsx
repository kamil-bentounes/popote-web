import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { postWithdrawal, proposalOptions, type CurrentProposal, type Proposal } from '../../api/ressources/budget-proposals'
import type { Setup } from '../../api/ressources/budget-setup'
import { budgetSettings as texts } from '../../textes/budget-settings'
import { Block } from '../../ui/Block'
import { Button } from '../../ui/Button'
import { formatAmount } from '../amount'
import { formatMonth } from '../calendar'
import { catchUpSentence, firstSeatOf, refusedChange } from '../proposalChanges'
import { StrongPhrase } from '../StrongPhrase'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useSettingsWrite } from './useSettingsWrite'

interface WithdrawalSend {
  proposalId: string
  key: CleIdempotence
}

/**
 * La proposition de budget en cours, sinon le refus de la dernière qu'on a faite (spec du monde Budget, § 12 et § 12.1) : la sienne
 * qui attend l'autre, celle de l'autre (on y répond sur l'écran Budget), ou « Léa a dit non ». Un retrait, un accord, ou le refus
 * d'une proposition de l'autre ne se disent pas ici.
 */
export function ProposalNote({ setup, current, partner, onWithdrawn }: { setup: Setup; current: CurrentProposal; partner: string; onWithdrawn: () => void }) {
  const { proposal, last_answered: last } = current
  if (proposal) {
    return (
      <Note>
        {proposal.i_am_author ? <Mine key={proposal.id} proposal={proposal} setup={setup} partner={partner} onWithdrawn={onWithdrawn} /> : <Theirs proposal={proposal} partner={partner} />}
      </Note>
    )
  }
  if (last?.state === 'refused' && last.i_am_author) {
    return (
      <Note>
        <p>
          <StrongPhrase phrase={texts.proposal.refused(partner, refusedChange(last, partner, firstSeatOf(setup)))} />
        </p>
      </Note>
    )
  }
  return null
}

function Note({ children }: { children: ReactNode }) {
  return (
    <Block as="section" aria-label={texts.proposal.name} className="flex flex-col gap-2 px-3 py-2.25 text-texte">
      {children}
    </Block>
  )
}

/** Le retrait fini emporte la note et son bouton : `onWithdrawn` dit où va le focus. */
function Mine({ proposal, setup, partner, onWithdrawn }: { proposal: Proposal; setup: Setup; partner: string; onWithdrawn: () => void }) {
  const queryClient = useQueryClient()
  const withdrawal = useSettingsWrite<WithdrawalSend>({
    scope: 'budget-proposal-withdrawal',
    write: ({ proposalId, key }) => postWithdrawal(proposalId, key),
    landed: async ({ proposalId }) => (await queryClient.fetchQuery({ ...proposalOptions, staleTime: 0 })).proposal?.id !== proposalId,
    replayable: true,
    onFinished: onWithdrawn,
  })
  // Un retrait déjà tenté repart avec sa clé : si le premier était passé, l'API ne retire rien deux fois.
  const withdraw = () => withdrawal.start(withdrawal.failure?.send ?? { proposalId: proposal.id, key: nouvelleCle() })
  return (
    <>
      <p>
        <StrongPhrase
          phrase={texts.proposal.proposed(partner, formatMonth(proposal.effective_month.slice(0, 7)), transfersOf(proposal, setup, partner), catchUpSentence(proposal))}
        />
      </p>
      <Button variant="blanc" size="petit" className="self-start" busy={withdrawal.busy} onClick={withdraw}>
        {texts.proposal.withdraw}
      </Button>
      <SettingsWriteLine write={withdrawal} onRetry={withdrawal.start} />
    </>
  )
}

function Theirs({ proposal, partner }: { proposal: Proposal; partner: string }) {
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-2">
      <StrongPhrase phrase={texts.proposal.fromPartner(proposal.author_name ?? partner)} />
      <Link to="/budget" className="lien">
        {texts.proposal.see}
      </Link>
    </p>
  )
}

/** « toi 714 €, Léa 357 € » : les virements que la proposition donnerait, le sien d'abord. */
function transfersOf(proposal: Proposal, setup: Setup, partner: string): string | null {
  const mine = (seatId: string) => setup.places.find((place) => place.id === seatId)?.is_me ?? false
  const written = [...proposal.new_transfers]
    .sort((a, b) => Number(mine(b.seat_id)) - Number(mine(a.seat_id)))
    .map((transfer) => `${mine(transfer.seat_id) ? texts.proposal.you : partner} ${formatAmount(transfer.amount.amount_cents)}`)
  return written.length === 0 ? null : written.join(', ')
}
