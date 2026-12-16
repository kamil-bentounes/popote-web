import { Link, Navigate } from '@tanstack/react-router'
import { useId, useRef, type Ref } from 'react'
import { useProposal, type CurrentProposal, type Proposal } from '../../api/ressources/budget-proposals'
import { useSetup, type Setup } from '../../api/ressources/budget-setup'
import { budget } from '../../textes/budget'
import { budgetSettings as texts } from '../../textes/budget-settings'
import { Block } from '../../ui/Block'
import { Bubble } from '../../ui/Bubble'
import { Fleche } from '../../ui/icones'
import { Ground } from '../../ui/Ground'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Sun } from '../../ui/Sun'
import { BudgetColumn } from '../BudgetColumn'
import { StrongPhrase } from '../StrongPhrase'
import { AdvancesSetting } from './AdvancesSetting'
import { BankSetting } from './BankSetting'
import { PersonalChargesSetting, SharedChargesSetting } from './ChargesSetting'
import { IncomeSetting } from './IncomeSetting'
import { LearnedSetting } from './LearnedSetting'
import { LeftoverSetting } from './LeftoverSetting'
import { PersonalAccountsSetting } from './PersonalAccountsSetting'
import { ProposalNote } from './ProposalNote'
import { SettingRow } from './SettingRow'
import { ShareSetting } from './ShareSetting'

/**
 * Les réglages du budget (spec du monde Budget, § 12) : Popote, la proposition en cours, puis la liste de ce qui est posé. Tout vient
 * du plan et de la proposition que rend l'API ; un changement qui touche aux virements est une proposition à l'autre (§ 12.1), et
 * l'écran ne la montre qu'une fois que l'API l'a ouverte. Un budget pas encore posé mène à « Poser le budget ».
 */
export function SettingsScreen() {
  const { data: setup } = useSetup()
  const { data: current } = useProposal()
  const list = useRef<HTMLUListElement>(null)
  if (setup?.state === 'drafting') return <Navigate to="/budget/poser" replace />
  const partner = setup?.places.find((place) => !place.is_me)?.display_name ?? budget.partnerWithoutName
  return (
    <Screen className="relative min-h-dvh overflow-clip">
      <Sun />
      <Ground className="top-57.5" />
      <BudgetColumn>
        <header className="flex items-center gap-2 px-4 pt-4">
          <Link to="/budget" aria-label={texts.backToBudget} className="lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit">
            <Fleche className="size-5 rotate-180" />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte shadow-dur-petit">{texts.heading}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2 px-4 pt-2">
          <Pot etat="repos" className="size-24 shrink-0" />
          <Bubble announce className="min-w-0 flex-auto text-texte">
            <StrongPhrase phrase={setup?.state === 'paused' ? budget.bubble.paused : texts.bubble} />
          </Bubble>
        </div>
        <div className="flex flex-col gap-2.25 px-4 pt-3 pb-6">
          {setup === undefined || current === undefined ? (
            <div aria-hidden="true" className="squelette h-48" />
          ) : (
            <>
              {setup.state !== 'paused' && <ProposalNote setup={setup} current={current} partner={partner} onWithdrawn={() => list.current?.focus()} />}
              <Settings ref={list} setup={setup} current={current} partner={partner} />
            </>
          )}
        </div>
      </BudgetColumn>
    </Screen>
  )
}

function Settings({ setup, current, partner, ref }: { setup: Setup; current: CurrentProposal; partner: string; ref: Ref<HTMLUListElement> }) {
  // Une seule proposition à la fois (§ 12.1) : tant qu'elle attend, ce qui touche aux virements ne se change pas. En pause (§ 11.5),
  // rien n'est à poser à un seul : les deux le reposeront au retour d'un membre.
  const waiting =
    setup.state === 'paused' ? texts.paused : current.proposal === null ? null : current.proposal.i_am_author ? texts.waitingFor(partner) : texts.waitingForMe
  const proposed = proposedIn(setup, current.proposal)
  return (
    <>
      <BankCard />
      <Block className="px-3.5 py-0.5">
        <ul ref={ref} tabIndex={-1} aria-label={texts.list} className="flex flex-col divide-y-[length:var(--trait-fin)] divide-filet focus-visible:outline-none">
          <PersonalAccountsSetting paused={setup.state === 'paused'} />
          <LeftoverSetting partner={partner} paused={setup.state === 'paused'} />
          <ShareSetting setup={setup} waiting={waiting} proposed={proposed.share} />
          <IncomeSetting setup={setup} waiting={waiting} proposed={proposed.incomes} />
          <SharedChargesSetting setup={setup} waiting={waiting} proposed={proposed.charges} />
          <PersonalChargesSetting setup={setup} />
          <AdvancesSetting />
          <LearnedSetting />
          <SettingRow name={texts.memory.name} summary={texts.memory.text} />
        </ul>
      </Block>
    </>
  )
}

/**
 * Ce que le plan lu porte déjà de la proposition ouverte : l'API y écrit le changement avant l'accord (0166), alors que le dernier
 * budget accepté vaut encore (§ 12.1). Les parts « Selon les revenus » suivent les revenus proposés.
 */
function proposedIn(setup: Setup, proposal: Proposal | null) {
  const types = new Set(proposal?.changes.map((change) => change.type))
  const incomes = types.has('income')
  return {
    incomes,
    share: types.has('share_rule') || (incomes && setup.share_rule === 'income'),
    charges: types.has('charge_added') || types.has('charge_changed') || types.has('charge_removed'),
  }
}

/** La banque du compte joint garde sa carte, ses boutons en vue (capture 49) : c'est d'elle que tout le budget se lit. */
function BankCard() {
  const headingId = useId()
  return (
    <Block as="section" aria-labelledby={headingId} className="flex flex-col gap-1 px-3.5 py-2.5 text-texte">
      <h2 id={headingId} className="leading-tight font-extrabold">
        {texts.bank.name}
      </h2>
      <BankSetting />
    </Block>
  )
}
