import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { postWithdrawal, proposalOptions, type CurrentProposal, type Proposal } from '../../api/ressources/budget-proposals'
import type { Setup } from '../../api/ressources/budget-setup'
import { budgetSettings as texts } from '../../textes/budget-settings'
import { budgetSetup } from '../../textes/budget-setup'
import { Block } from '../../ui/Block'
import { Button } from '../../ui/Button'
import { formatAmount } from '../amount'
import { formatMonth } from '../calendar'
import { chargeOf, formatCost, isShareRule } from '../proposalChanges'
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
export function ProposalNote({ setup, current, partner }: { setup: Setup; current: CurrentProposal; partner: string }) {
  const { proposal, last_answered: last } = current
  if (proposal) return <Note>{proposal.i_am_author ? <Mine key={proposal.id} proposal={proposal} setup={setup} partner={partner} /> : <Theirs proposal={proposal} partner={partner} />}</Note>
  if (last?.state === 'refused' && last.i_am_author) {
    return (
      <Note>
        <p>
          <StrongPhrase phrase={texts.proposal.refused(partner, refusedChange(last, setup))} />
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

function Mine({ proposal, setup, partner }: { proposal: Proposal; setup: Setup; partner: string }) {
  const queryClient = useQueryClient()
  const withdrawal = useSettingsWrite<WithdrawalSend>({
    scope: 'budget-proposal-withdrawal',
    write: ({ proposalId, key }) => postWithdrawal(proposalId, key),
    landed: async ({ proposalId }) => (await queryClient.fetchQuery({ ...proposalOptions, staleTime: 0 })).proposal?.id !== proposalId,
    replayable: true,
  })
  // Un retrait déjà tenté repart avec sa clé : si le premier était passé, l'API ne retire rien deux fois.
  const withdraw = () => withdrawal.start(withdrawal.failure?.send ?? { proposalId: proposal.id, key: nouvelleCle() })
  return (
    <>
      <p>
        <StrongPhrase phrase={texts.proposal.proposed(partner, formatMonth(proposal.effective_month.slice(0, 7)), transfersOf(proposal, setup, partner))} />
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

/**
 * Ce que disait la proposition refusée, quand c'est un seul changement (§ 12.1) : son revenu (« ton revenu à 2 800 € »), la règle de
 * partage (« le partage « Moitié-moitié » »), une charge (« la charge « Électricité » à 65 € ») ou « Verser plus » (« les 240 € de
 * plus de février »).
 */
function refusedChange(proposal: Proposal, setup: Setup): string | null {
  const [change, ...others] = proposal.changes
  if (change === undefined || others.length > 0) return null
  switch (change.type) {
    case 'share_rule': {
      const rule = change.after?.rule
      return isShareRule(rule) ? texts.proposal.shareRule(budgetSetup.share.rules[rule]) : null
    }
    case 'income': {
      const mine = setup.places.find((place) => place.id === change.seat_id)?.is_me
      return mine && typeof change.after_cents === 'number' ? texts.proposal.myIncome(formatAmount(change.after_cents)) : null
    }
    case 'charge_changed': {
      const charge = chargeOf(change.after)
      return charge && texts.proposal.charge(charge.label, charge.cost && formatCost(charge.cost))
    }
    case 'charge_added': {
      const charge = chargeOf(change.charge)
      return charge && texts.proposal.newCharge(charge.label)
    }
    case 'charge_removed': {
      const charge = chargeOf(change.charge)
      return charge && texts.proposal.removedCharge(charge.label)
    }
    case 'shortfall':
      return change.amount_cents == null || change.month == null ? null : texts.proposal.payMore(formatAmount(change.amount_cents), formatMonth(change.month))
  }
}
