import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useRef } from 'react'
import { budgetOptions, isJointConnected, type BudgetState } from '../../api/ressources/budget'
import { bankConnectionsOptions, isInPlace } from '../../api/ressources/budget-bank'
import { budgetSettings } from '../../textes/budget-settings'
import { nameOf } from '../phrases'
import { ConfirmedAction } from './ConfirmedAction'
import { ReadFailure } from './ReadFailure'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useDisconnect, validity } from './bankAccess'

const texts = budgetSettings.bank

/**
 * « Caisse d'Épargne Bretagne Pays de Loire. Compte joint, branché par toi. Léa peut le reprendre. Accès donné jusqu'au 12 mai 2027. »
 * Un compte encore à choisir n'est ni branché, ni lu, ni à reprendre : la carte dit seulement qui doit le choisir.
 */
function summaryOf({ bank, partner }: BudgetState): string {
  if (bank.state === 'none' || bank.granted_by === null) return texts.none
  const mine = bank.granted_by.is_me
  const bankName = bank.bank_name !== null && `${bank.bank_name}.`
  if (bank.state === 'choosing_account') return [bankName, mine ? texts.toChoose : texts.partnerToChoose(nameOf(bank.granted_by))].filter(Boolean).join(' ')
  const takeOver = mine ? partner.joined && texts.partnerCanTakeOver(nameOf(partner)) : bank.can_take_over && texts.iCanTakeOver
  return [bankName, texts.joint(mine ? texts.you : nameOf(bank.granted_by)), takeOver, validity(bank.state === 'stopped', bank.valid_until)]
    .filter(Boolean)
    .join(' ')
}

/**
 * La ligne « Banque » des réglages (spec du monde Budget, § 11.2, § 11.4 et § 12) : la banque du compte joint, qui l'a branchée et
 * jusqu'à quand. L'accès est à celui qui l'a donné : lui seul le renouvelle, change de banque ou le débranche, l'autre peut le reprendre.
 */
export function BankSetting() {
  const { data: state, isError, refetch } = useQuery(budgetOptions)
  const { data: connections } = useQuery(bankConnectionsOptions)
  const summary = useRef<HTMLParagraphElement>(null)
  const write = useDisconnect(summary)
  const navigate = useNavigate()
  if (state === undefined) return isError ? <ReadFailure text={texts.failed} onRetry={() => void refetch()} focusAfter={summary} /> : null
  const joint = connections?.items.find((connection) => connection.account_use === 'joint' && connection.can_manage && isInPlace(connection))
  return (
    <>
      <p ref={summary} tabIndex={-1}>
        {summaryOf(state)}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {state.bank.state === 'choosing_account' && state.bank.granted_by?.is_me && (
          // Le retour de la banque reprend le choix laissé en plan, comme au rechargement de l'écran du choix.
          <Link to="/budget/banque/retour" search={{ issue: 'received', usage: 'joint', geste: 'new' }} className="lien">
            {texts.choose}
          </Link>
        )}
        {!isJointConnected(state.bank) && (
          <Link to="/budget/banque" className="lien">
            {texts.connect}
          </Link>
        )}
        {joint && (
          <Link to="/budget/banque/renouveler" className="lien">
            {texts.renew}
          </Link>
        )}
        {state.bank.can_take_over && (
          <Link to="/budget/banque/reprendre" className="lien">
            {texts.takeOver}
          </Link>
        )}
      </div>
      {joint && (
        <>
          <ConfirmedAction action={texts.changeBank} confirm={texts.changeBankConfirm} pause={write.busy} onConfirm={() => void navigate({ to: '/budget/banque/changer' })} />
          <ConfirmedAction action={texts.disconnect} confirm={texts.confirm} busy={write.busy} onConfirm={() => write.start(joint)} />
        </>
      )}
      <SettingsWriteLine write={write} onRetry={write.start} />
    </>
  )
}
