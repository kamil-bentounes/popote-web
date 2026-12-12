import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { budgetOptions } from '../../api/ressources/budget'
import { bankConnectionsOptions, isInPlace, type BankConnection } from '../../api/ressources/budget-bank'
import { budgetSettings } from '../../textes/budget-settings'
import { nameOf } from '../phrases'
import { Disconnect } from './Disconnect'
import { ReadFailure } from './ReadFailure'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useDisconnect, validity } from './bankAccess'

const texts = budgetSettings.personalAccounts

const maskedAccounts = (connection: BankConnection) => connection.accounts.filter((account) => account.chosen).map((account) => texts.masked(account.last4))

/**
 * La ligne « Comptes perso » des réglages (spec du monde Budget, § 11.6 et § 12) : les siens, par leurs quatre derniers chiffres et
 * jusqu'à quand, que son titulaire seul renouvelle et débranche ; de ceux de l'autre, seulement qu'il en a. On en branche autant
 * qu'on veut ; brancher et renouveler passent par l'écran de la banque.
 */
export function PersonalAccountsSetting() {
  const { data: state, isError, refetch } = useQuery(budgetOptions)
  const { data: connections } = useQuery(bankConnectionsOptions)
  const summary = useRef<HTMLDivElement>(null)
  const write = useDisconnect(summary)
  const [removing, setRemoving] = useState<string | null>(null)
  const remove = (connection: BankConnection) => {
    setRemoving(connection.id)
    write.start(connection)
  }
  if (state === undefined) return isError ? <ReadFailure text={texts.failed} onRetry={() => void refetch()} /> : null
  const mine = connections?.items.filter((connection) => connection.account_use === 'personal' && connection.can_manage && isInPlace(connection)) ?? []
  const { personal } = state
  return (
    <>
      <div ref={summary} tabIndex={-1} className="flex flex-col gap-1">
        {!personal.any_connected && mine.length === 0 && <p>{texts.none}</p>}
        {mine.map((connection) => (
          <p key={connection.id}>
            {[texts.mine(maskedAccounts(connection)), validity(connection.state === 'expired', connection.valid_until)].filter(Boolean).join(' ')}
          </p>
        ))}
        {personal.partner.connected && <p>{texts.partner(nameOf(state.partner))}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {mine.map((connection) => (
          <Link key={connection.id} to="/budget/banque/renouveler" search={{ compte: connection.id }} className="lien">
            {texts.renew(maskedAccounts(connection))}
          </Link>
        ))}
        <Link to="/budget/banque/perso" className="lien">
          {texts.connect}
        </Link>
      </div>
      {mine.map((connection) => (
        <Disconnect
          key={connection.id}
          label={texts.disconnect(maskedAccounts(connection))}
          confirm={texts.confirm}
          busy={write.busy && removing === connection.id}
          pause={write.busy && removing !== connection.id}
          onConfirm={() => remove(connection)}
        />
      ))}
      <SettingsWriteLine write={write} onRetry={remove} />
    </>
  )
}
