import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState } from 'react'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { fetchFreshLeftover, postLeftoverRule, useLeftover, type CurrentLeftover, type LeftoverRule } from '../../api/ressources/budget-leftover'
import { postWithdrawal } from '../../api/ressources/budget-proposals'
import { budgetSettings } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { Choices } from '../setup/Choices'
import { StrongPhrase } from '../StrongPhrase'
import { ReadFailure } from './ReadFailure'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useEditing } from './useEditing'
import { useSettingsWrite } from './useSettingsWrite'

const texts = budgetSettings.leftover

// Les trois réponses du § 10 dans leur ordre, puis la question de chaque mois.
const CHOICES: readonly LeftoverRule[] = ['take', 'cushion', 'deduct', 'ask']

interface RuleSend {
  rule: LeftoverRule
  key: CleIdempotence
}

interface WithdrawalSend {
  proposalId: string
  key: CleIdempotence
}

/**
 * La ligne « Le reste du mois » des réglages (spec du monde Budget, § 10, § 12 et § 12.1) : la règle du foyer, puis le choix pour
 * la changer. Changer la règle est une proposition à l'autre, qui vaut à partir du point suivant ; elle ne se change pas tant
 * qu'une proposition sur la règle, ou sur le reste d'un mois, attend une réponse, ni en pause (`paused`, § 11.5). Une proposition
 * de budget ne la bloque pas : la décision du reste est une demande à part.
 */
export function LeftoverSetting({ partner, paused }: { partner: string; paused: boolean }) {
  const queryClient = useQueryClient()
  const { data: current, isError, refetch } = useLeftover()
  const { editing, opener, open, close, dismiss } = useEditing()
  const summary = useRef<HTMLDivElement>(null)
  const proposal = useSettingsWrite<RuleSend>({
    scope: 'budget-settings-leftover',
    write: ({ rule, key }) => postLeftoverRule(rule, key),
    landed: async ({ rule }) => {
      const fresh = await fetchFreshLeftover(queryClient)
      // Déjà acceptée par l'autre, elle est la règle ; sinon, elle attend sous notre nom.
      return fresh.rule_proposal?.proposer.is_me ? fresh.rule_proposal.rule === rule : fresh.rule === rule
    },
    replayable: true,
    onFinished: () => {
      dismiss()
      summary.current?.focus()
    },
  })
  if (current === undefined) return isError ? <ReadFailure text={texts.failed} onRetry={() => void refetch()} /> : null

  const { rule, rule_proposal: ruleProposal } = current
  const waiting = paused ? budgetSettings.paused : waitingOf(current, partner)
  const changeable = ruleProposal === null && waiting === null
  // Une proposition arrivée pendant le choix (relue avec le reste du budget) le referme : la règle ne se change plus.
  if (editing && !changeable) dismiss()
  const propose = (chosen: LeftoverRule) => (chosen === rule ? close() : proposal.start({ rule: chosen, key: nouvelleCle() }))

  return (
    <>
      <div ref={summary} tabIndex={-1} className="flex flex-col gap-1">
        <p>{texts.rules[rule]}</p>
        {ruleProposal && (
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <StrongPhrase
              phrase={
                ruleProposal.proposer.is_me
                  ? texts.proposed(partner, texts.choices[ruleProposal.rule])
                  : texts.fromPartner(ruleProposal.proposer.first_name ?? partner, texts.choices[ruleProposal.rule])
              }
            />
            {!ruleProposal.proposer.is_me && (
              <Link to="/budget" className="lien">
                {budgetSettings.proposal.see}
              </Link>
            )}
          </p>
        )}
        {waiting !== null && <p className="text-note">{waiting}</p>}
      </div>
      {ruleProposal?.proposer.is_me && <Withdrawal key={ruleProposal.id} proposalId={ruleProposal.id} onFinished={() => summary.current?.focus()} />}
      {changeable &&
        (editing ? (
          <LeftoverRuleForm rule={rule} busy={proposal.busy} onPropose={propose} onCancel={close} />
        ) : (
          <Button ref={opener} variant="blanc" size="petit" className="self-start" onClick={open}>
            {texts.change}
          </Button>
        ))}
      <SettingsWriteLine write={proposal} onRetry={proposal.start} />
    </>
  )
}

/** « Retirer ma proposition » : la règle reste celle du foyer. Une par proposition, pour qu'un retrait incertain ne vise pas la suivante. */
function Withdrawal({ proposalId, onFinished }: { proposalId: string; onFinished: () => void }) {
  const queryClient = useQueryClient()
  const withdrawal = useSettingsWrite<WithdrawalSend>({
    scope: 'budget-settings-leftover',
    write: (send) => postWithdrawal(send.proposalId, send.key),
    landed: async (send) => (await fetchFreshLeftover(queryClient)).rule_proposal?.id !== send.proposalId,
    replayable: true,
    onFinished,
  })
  // Un retrait déjà tenté repart avec sa clé : si le premier était passé, l'API ne retire rien deux fois.
  const withdraw = () => withdrawal.start(withdrawal.failure?.send ?? { proposalId, key: nouvelleCle() })
  return (
    <>
      <Button variant="blanc" size="petit" className="self-start" busy={withdrawal.busy} onClick={withdraw}>
        {budgetSettings.proposal.withdraw}
      </Button>
      <SettingsWriteLine write={withdrawal} onRetry={withdrawal.start} />
    </>
  )
}

/** Le reste d'un mois proposé et pas encore répondu : la règle attend la réponse, la sienne ou celle de l'autre. */
function waitingOf({ leftover }: CurrentLeftover, partner: string): string | null {
  if (leftover?.proposal_id == null) return null
  return leftover.proposer?.is_me ? budgetSettings.waitingFor(partner) : budgetSettings.waitingForMe
}

/** Le choix de la règle, ouvert sur celle du foyer. */
function LeftoverRuleForm({ rule, busy, onPropose, onCancel }: { rule: LeftoverRule; busy: boolean; onPropose: (rule: LeftoverRule) => void; onCancel: () => void }) {
  const [chosen, setChosen] = useState(rule)
  const name = useId()
  const form = useRef<HTMLDivElement>(null)
  useEffect(() => form.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus(), [])
  return (
    <div ref={form} className="flex flex-col gap-3">
      <Choices legend={texts.legend} name={name} options={CHOICES.map((value) => ({ value, text: texts.choices[value] }))} value={chosen} onChange={setChosen} />
      <div className="flex flex-wrap gap-2">
        <Button size="petit" busy={busy} onClick={() => onPropose(chosen)}>
          {texts.confirm}
        </Button>
        <Button variant="blanc" size="petit" onClick={onCancel}>
          {texts.cancel}
        </Button>
      </div>
    </div>
  )
}
