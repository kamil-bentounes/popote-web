import { useQuery } from '@tanstack/react-query'
import { Link, Navigate } from '@tanstack/react-router'
import { useState } from 'react'
import { bankConnectionsOptions, type AccountUse, type BankConnection } from '../../api/ressources/budget-bank'
import { budgetBank as texts } from '../../textes/budget-bank'
import { AccountChoice } from './AccountChoice'
import { BankLayout, headingOf, StepTitle } from './BankLayout'
import { FirstReading } from './FirstReading'
import { readingTargetOf, type ReadingTarget } from './readingTarget'

/** Ce que le retour de la banque a donné, tel que l'API l'a dit à l'échange du jeton ; `lost` : rien d'exploitable (pas de jeton, `404`, `410`). */
export type ReturnIssue = 'received' | 'refused' | 'no_accounts' | 'lost'

/**
 * La demande que le retour termine, telle que l'API la dit : un renouvellement, une reprise ou un changement de banque nomme l'accès
 * qu'il remplace ; un branchement ou un changement de banque, la banque ou la caisse choisie (`bank`, absente d'une adresse d'avant).
 */
export type ReturnedRequest =
  | { use: AccountUse; purpose: 'new'; bank?: string }
  | { use: AccountUse; purpose: 'renew' | 'take_over'; supersedes: string }
  | { use: AccountUse; purpose: 'change_bank'; supersedes: string; bank?: string }

/**
 * Les étapes 5 et 6 de « Brancher le compte joint » (spec du monde Budget, § 11.1) ou d'un compte perso (§ 11.6), après le retour
 * de la banque. Le jeton est déjà
 * échangé et l'adresse nettoyée (la route s'en charge) : l'écran reprend la demande depuis le serveur, ce qui marche aussi après
 * une reconnexion, dans un autre navigateur ou après un rechargement.
 */
export function BankReturn({ issue, request }: { issue: ReturnIssue; request: ReturnedRequest | undefined }) {
  return issue === 'received' ? <ResumeRequest request={request} /> : <ReturnFailure issue={issue} request={request} />
}

const FAILURES = { refused: texts.failures.refused, no_accounts: texts.failures.noAccounts, lost: texts.failures.lost } as const

/**
 * Rien n'est branché : le dire, sous le titre de la demande, et laisser « Réessayer » ou « Plus tard ». Sans demande connue (un
 * retour perdu : l'API ne dit rien d'une demande qu'elle ne trouve pas), le titre et la relance du compte joint.
 */
function ReturnFailure({ issue, request }: { issue: Exclude<ReturnIssue, 'received'>; request: ReturnedRequest | undefined }) {
  const failure = FAILURES[issue]
  return (
    <BankLayout bubble={failure} heading={request === undefined ? texts.heading : headingOf(request.use, request.purpose)} worried>
      <StepTitle focus>
        {failure.strong}
        {failure.after}
      </StepTitle>
      <Retry request={request} />
      <Link to="/budget" className="lien self-center py-2 text-bouton">
        {texts.later}
      </Link>
    </BankLayout>
  )
}

/**
 * « Réessayer » reprend le même geste : brancher ou changer de banque, vers la même banque et la même caisse (§ 11.1) ; renouveler
 * (le joint, ou ce compte perso-là) ; reprendre le joint.
 */
function Retry({ request }: { request: ReturnedRequest | undefined }) {
  // Une banque choisie, l'adresse la redonne au parcours (`?banque=`) ; sans elle, il repart du choix de la banque.
  const atBank = (bank: string | undefined) => (bank === undefined ? {} : { banque: bank })
  switch (request?.purpose) {
    case 'take_over':
      return (
        <Link to="/budget/banque/reprendre" className="bouton">
          {texts.retry}
        </Link>
      )
    case 'renew':
      return (
        <Link to="/budget/banque/renouveler" search={request.use === 'personal' ? { compte: request.supersedes } : {}} className="bouton">
          {texts.retry}
        </Link>
      )
    case 'change_bank':
      return (
        <Link to="/budget/banque/changer" search={atBank(request.bank)} className="bouton">
          {texts.retry}
        </Link>
      )
    case 'new':
    case undefined:
      return (
        <Link to={request?.use === 'personal' ? '/budget/banque/perso' : '/budget/banque'} search={atBank(request?.bank)} className="bouton">
          {texts.retry}
        </Link>
      )
  }
}

/** Le plus récent accord donné à la banque finit le plus tard : 180 jours après lui (§ 11.4). Sans fin connue, il passe après. */
const endOf = (connection: BankConnection) => (connection.valid_until === null ? 0 : Date.parse(connection.valid_until))
const newestFirst = (a: BankConnection, b: BankConnection) => endOf(b) - endOf(a)

/**
 * La demande de la personne : le compte, joint ou perso, qu'elle a commencé à brancher. Ses comptes à choisir d'abord : c'est d'eux
 * que la banque revient ; sinon celui dont la première lecture tourne. Le retour dit le compte de la demande, pas laquelle : un choix
 * laissé en plan plus tôt ne passe pas devant le plus récent.
 */
const pendingOf = (items: BankConnection[] | undefined, use: AccountUse | undefined) => {
  const mine = items?.filter((item) => item.owner.is_me && (use === undefined || item.account_use === use)).sort(newestFirst) ?? []
  return mine.find((item) => item.state === 'choosing_account') ?? mine.find((item) => item.state === 'reading')
}

interface ReadingState extends ReadingTarget {
  /** La fin du nouvel accès, quand il en renouvelle un. */
  renewedUntil: string | null
}

/** Sans demande dans l'adresse (une adresse d'avant), la personne branche un compte : celui que la connexion dit. */
function ResumeRequest({ request }: { request: ReturnedRequest | undefined }) {
  const connections = useQuery({ ...bankConnectionsOptions, throwOnError: (_error, query) => query.state.data === undefined })
  const pending = pendingOf(connections.data?.items, request?.use)
  const purpose = request?.purpose ?? 'new'
  // Une fois la lecture commencée (ici ou avant un rechargement), l'écran y reste : la connexion passée à « branchée » ne le renvoie pas ailleurs.
  const [reading, setReading] = useState<ReadingState | null>(null)
  if (reading === null && pending?.state === 'reading') {
    setReading({ ...readingTargetOf(pending), renewedUntil: purpose === 'renew' ? pending.valid_until : null })
  }
  if (reading !== null) return <FirstReading target={reading} purpose={purpose} renewedUntil={reading.renewedUntil} />
  if (connections.data === undefined) {
    return (
      <BankLayout bubble={null}>
        <div aria-hidden="true" className="squelette h-32" />
      </BankLayout>
    )
  }
  if (pending?.state === 'choosing_account') {
    const renewedUntil = purpose === 'renew' ? pending.valid_until : null
    return <AccountChoice connection={pending} purpose={purpose} onChosen={(target) => setReading({ ...target, renewedUntil })} />
  }
  // Plus rien à reprendre (déjà branché, ou repris par l'autre) : le budget dit où en est la banque.
  return <Navigate to="/budget" replace />
}
