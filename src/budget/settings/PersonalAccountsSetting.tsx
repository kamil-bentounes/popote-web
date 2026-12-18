import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { budgetOptions } from '../../api/ressources/budget'
import { bankConnectionsOptions, isInPlace, type BankConnection } from '../../api/ressources/budget-bank'
import { budgetSettings } from '../../textes/budget-settings'
import { nameOf } from '../phrases'
import { ConfirmedAction } from './ConfirmedAction'
import { ReadFailure } from './ReadFailure'
import { SettingRow } from './SettingRow'
import { SettingsWriteLine } from './SettingsWriteLine'
import { useDisconnect, validity } from './bankAccess'

const texts = budgetSettings.personalAccounts

const maskedAccounts = (connection: BankConnection) => connection.accounts.filter((account) => account.chosen).map((account) => texts.masked(account.last4))

/**
 * La ligne « Comptes perso » des réglages (spec du monde Budget, § 11.6 et § 12) : les siens, par leurs quatre derniers chiffres et
 * jusqu'à quand, que son titulaire seul renouvelle et débranche ; de ceux de l'autre, seulement qu'il en a. On en branche autant
 * qu'on veut ; brancher et renouveler passent par l'écran de la banque. En pause (`paused`, § 11.5), l'API refuse de brancher comme de
 * renouveler (`409 plan_en_pause`) : la ligne le dit, et ne garde que « Débrancher ».
 */
export function PersonalAccountsSetting({ paused }: { paused: boolean }) {
  const { data: state, isError, refetch } = useQuery(budgetOptions)
  const { data: connections } = useQuery(bankConnectionsOptions)
  const [open, setOpen] = useState(false)
  const row = useRef<HTMLLIElement>(null)
  const write = useDisconnect(row)
  const [removing, setRemoving] = useState<string | null>(null)
  const remove = (connection: BankConnection) => {
    setRemoving(connection.id)
    return write.run(connection)
  }
  if (state === undefined) {
    return (
      <SettingRow ref={row} name={texts.name}>
        {isError && <ReadFailure text={texts.failed} onRetry={() => void refetch()} focusAfter={row} />}
      </SettingRow>
    )
  }
  const mine = connections?.items.filter((connection) => connection.account_use === 'personal' && connection.can_manage && isInPlace(connection)) ?? []
  const { personal } = state
  const lines = [
    !personal.any_connected && mine.length === 0 && texts.none,
    ...mine.map((connection) => [texts.mine(maskedAccounts(connection)), validity(connection.state === 'expired', connection.valid_until)].filter(Boolean).join(' ')),
    personal.partner.connected && texts.partner(nameOf(state.partner)),
  ].filter((line) => typeof line === 'string')
  return (
    <SettingRow
      ref={row}
      name={texts.name}
      summary={lines.map((line) => (
        <span key={line} className="block">
          {line}
        </span>
      ))}
      disclosure={paused && mine.length === 0 ? undefined : { open, onToggle: () => setOpen(!open) }}
      panel={
        <>
          {!paused && (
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
          )}
          {mine.map((connection) => (
            <ConfirmedAction
              key={connection.id}
              action={budgetSettings.bank.disconnect}
              label={texts.disconnect(maskedAccounts(connection))}
              confirm={texts.confirm(maskedAccounts(connection).length)}
              busy={write.busy && removing === connection.id}
              pause={write.busy && removing !== connection.id}
              onConfirm={() => remove(connection)}
            />
          ))}
        </>
      }
    >
      {paused && <p className="text-note">{budgetSettings.paused}</p>}
      <SettingsWriteLine write={write} onRetry={(connection) => void remove(connection)} />
    </SettingRow>
  )
}
