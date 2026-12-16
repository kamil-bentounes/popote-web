import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { startAuthorization, type AccountUse, type AuthorizationPurpose, type BankChosen, type BankProposal } from '../../api/ressources/budget-bank'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { budgetBank as texts } from '../../textes/budget-bank'
import { Block } from '../../ui/Block'
import { Button } from '../../ui/Button'
import { Coche } from '../../ui/icones'
import { StrongPhrase } from '../StrongPhrase'
import { BankLayout, StepTitle } from './BankLayout'
import { BankList } from './BankList'
import { goToBank } from './leave'

// L'API ne branche qu'une banque française : c'est le seul pays de sa liste (`BanqueChoisie`).
type Aspsp = BankChosen
// `picked` : la banque ou la caisse qui avait ouvert l'étape suivante ; « Étape d'avant » y rend le focus (§ 18).
type Choosing = { kind: 'bank'; picked?: string } | { kind: 'branch'; bank: BankProposal; picked?: string }
type Step = Choosing | { kind: 'promises'; aspsp: Aspsp; from: Choosing }

// Le compte joint se branche depuis le budget ; un compte perso, depuis les réglages (§ 11.6) : « Plus tard » y ramène.
const FLOWS = {
  joint: { heading: texts.heading, bubble: texts.bank.bubble, later: '/budget' },
  personal: { heading: texts.personal.heading, bubble: texts.personal.bubble, later: '/budget/reglages' },
} as const

/**
 * Les trois premières étapes de « Brancher le compte joint » (spec du monde Budget, § 11.1), ou d'un compte perso (§ 11.6) : la
 * banque, sa caisse s'il y en a, les quatre promesses, puis le départ chez la banque. Rien n'est gardé dans l'appareil : la demande
 * d'accord est chez l'API.
 */
export function BankStart({ use }: { use: AccountUse }) {
  const flow = FLOWS[use]
  const [step, setStep] = useState<Step>({ kind: 'bank' })
  // L'étape qui paraît après un choix reçoit le focus ; pas la première, que la page ouvre.
  const [moved, setMoved] = useState(false)
  const go = (next: Step) => {
    setMoved(true)
    setStep(next)
  }
  const pick = (from: Choosing) => (bank: BankProposal) =>
    bank.entities_count > 1 ? go({ kind: 'branch', bank }) : go({ kind: 'promises', aspsp: { name: bank.name, country: 'FR' }, from: { ...from, picked: bank.name } })
  switch (step.kind) {
    case 'bank':
      return (
        <BankLayout bubble={flow.bubble} heading={flow.heading}>
          <StepTitle key="bank" focus={moved}>
            {texts.bank.stepTitle}
          </StepTitle>
          <BankList key="bank" group={null} labels={texts.bank} returnTo={step.picked} onPick={pick(step)} />
          <Later use={use} />
        </BankLayout>
      )
    case 'branch':
      return (
        <BankLayout bubble={texts.branch.bubble} heading={flow.heading} onBack={() => go({ kind: 'bank', picked: step.bank.name })}>
          <StepTitle key="branch" focus={moved}>
            {texts.branch.stepTitle}
          </StepTitle>
          <p className="px-1 text-note">{texts.branch.note(step.bank.name, step.bank.entities_count)}</p>
          <BankList key={step.bank.name} group={step.bank.group?.name ?? step.bank.name} labels={texts.branch} returnTo={step.picked} onPick={pick(step)} />
          <Later use={use} />
        </BankLayout>
      )
    case 'promises':
      return (
        <BankLayout bubble={texts.promises.bubble} heading={flow.heading} onBack={() => go(step.from)}>
          <Promises key={step.aspsp.name} use={use} purpose={{ purpose: 'new', aspsp: step.aspsp }} focus={moved} />
        </BankLayout>
      )
  }
}

function Later({ use }: { use: AccountUse }) {
  return (
    <Link to={FLOWS[use].later} className="lien self-center py-2 text-bouton">
      {texts.later}
    </Link>
  )
}

/** Les quatre promesses, puis le départ. Une demande qui échoue se rejoue avec le même identifiant et la même clé. */
export function Promises({ use, purpose, focus }: { use: AccountUse; purpose: AuthorizationPurpose; focus: boolean }) {
  const [attempt] = useState(() => ({ id: crypto.randomUUID(), key: nouvelleCle() }))
  const [unsafe, setUnsafe] = useState(false)
  const start = useMutation({
    mutationFn: () => startAuthorization(attempt.id, use, purpose, attempt.key),
    onSuccess: (started) => setUnsafe(!goToBank(started.url)),
  })
  const failure = unsafe ? texts.promises.unsafe : start.isError ? phraseDErreur(start.error).phrase : null
  return (
    <>
      <StepTitle focus={focus}>{texts.promises.stepTitle}</StepTitle>
      <Block className="px-3.5 py-1.5">
        <ul aria-label={texts.promises.stepTitle}>
          {texts.promises.items(use).map((promise) => (
            <li key={promise.strong} className="flex items-start gap-2.5 border-t-[2.5px] border-filet py-2 text-texte first:border-t-0">
              <Coche className="mt-0.5 size-5 shrink-0" />
              <span>
                <StrongPhrase phrase={promise} />
              </span>
            </li>
          ))}
        </ul>
      </Block>
      {failure !== null && (
        <p role="alert" className="px-1 text-texte text-erreur">
          {failure}
        </p>
      )}
      <Button busy={start.isPending || (start.isSuccess && !unsafe)} pause={unsafe} onClick={() => start.mutate()}>
        {texts.promises.go}
      </Button>
      <Later use={use} />
    </>
  )
}
