import { useQuery } from '@tanstack/react-query'
import { Link, Navigate } from '@tanstack/react-router'
import { useState } from 'react'
import { bankConnectionsOptions, isInPlace, type BankConnection } from '../../api/ressources/budget-bank'
import { budgetBank as texts } from '../../textes/budget-bank'
import { AccountChoice } from './AccountChoice'
import { BankLayout } from './BankLayout'
import { FirstReading } from './FirstReading'
import { readingTargetOf, type ReadingTarget } from './readingTarget'

/** Ce que le retour de la banque a donné, tel que l'API l'a dit à l'échange du jeton ; `lost` : rien d'exploitable (pas de jeton, `404`, `410`). */
export type ReturnIssue = 'received' | 'refused' | 'no_accounts' | 'lost'

/**
 * Les étapes 5 et 6 de « Brancher le compte joint » (spec du monde Budget, § 11.1) ou d'un compte perso (§ 11.6), après le retour
 * de la banque. Le jeton est déjà
 * échangé et l'adresse nettoyée (la route s'en charge) : l'écran reprend la demande depuis le serveur, ce qui marche aussi après
 * une reconnexion, dans un autre navigateur ou après un rechargement.
 */
export function BankReturn({ issue }: { issue: ReturnIssue }) {
  return issue === 'received' ? <ResumeRequest /> : <ReturnFailure issue={issue} />
}

const FAILURES = { refused: texts.failures.refused, no_accounts: texts.failures.noAccounts, lost: texts.failures.lost } as const

/** Rien n'est branché : le dire, et laisser « Réessayer » ou « Plus tard ». */
function ReturnFailure({ issue }: { issue: Exclude<ReturnIssue, 'received'> }) {
  return (
    <BankLayout bubble={FAILURES[issue]} worried>
      <Link to="/budget/banque" className="bouton">
        {texts.retry}
      </Link>
      <Link to="/budget" className="lien self-center py-2 text-bouton">
        {texts.later}
      </Link>
    </BankLayout>
  )
}

/** Le plus récent accord donné à la banque finit le plus tard : 180 jours après lui (§ 11.4). Sans fin connue, il passe après. */
const endOf = (connection: BankConnection) => (connection.valid_until === null ? 0 : Date.parse(connection.valid_until))
const newestFirst = (a: BankConnection, b: BankConnection) => endOf(b) - endOf(a)

/**
 * La demande de la personne : le compte, joint ou perso, qu'elle a commencé à brancher. Ses comptes à choisir d'abord : c'est d'eux
 * que la banque revient ; sinon celui dont la première lecture tourne. Le retour ne dit pas de quelle demande il vient : un choix
 * laissé en plan plus tôt ne passe pas devant le plus récent.
 */
const pendingOf = (items: BankConnection[] | undefined) => {
  const mine = items?.filter((item) => item.owner.is_me).sort(newestFirst) ?? []
  return mine.find((item) => item.state === 'choosing_account') ?? mine.find((item) => item.state === 'reading')
}

/**
 * Renouveler le joint (§ 11.4) : pendant le choix, un autre joint de la personne est encore en place ; le choix le remplace, puis
 * l'API le révoque. Rend la fin du nouvel accès. Reprendre le joint de l'autre n'est pas un renouvellement ; un compte perso en place
 * non plus : la personne en branche autant qu'elle veut, et rien ne dit lequel une demande remplace.
 */
const renewedUntil = (pending: BankConnection, items: BankConnection[]) =>
  pending.account_use === 'joint' && items.some((item) => item.id !== pending.id && item.account_use === 'joint' && item.owner.is_me && isInPlace(item))
    ? pending.valid_until
    : null

interface ReadingState extends ReadingTarget {
  chosenHere: boolean
  /** Ce que l'écran sait seulement au choix : après un rechargement pendant la lecture, la fin dit la phrase de toujours. */
  renewedUntil: string | null
}

function ResumeRequest() {
  const connections = useQuery({ ...bankConnectionsOptions, throwOnError: (_error, query) => query.state.data === undefined })
  const pending = pendingOf(connections.data?.items)
  // Une fois la lecture commencée (ici ou avant un rechargement), l'écran y reste : la connexion passée à « branchée » ne le renvoie pas ailleurs.
  const [reading, setReading] = useState<ReadingState | null>(null)
  if (reading === null && pending?.state === 'reading') {
    setReading({ ...readingTargetOf(pending), chosenHere: false, renewedUntil: null })
  }
  if (reading !== null) return <FirstReading target={reading} focus={reading.chosenHere} renewedUntil={reading.renewedUntil} />
  if (connections.data === undefined) {
    return (
      <BankLayout bubble={null}>
        <div aria-hidden="true" className="squelette h-32" />
      </BankLayout>
    )
  }
  if (pending?.state === 'choosing_account') {
    const until = renewedUntil(pending, connections.data.items)
    return <AccountChoice connection={pending} onChosen={(target) => setReading({ ...target, chosenHere: true, renewedUntil: until })} />
  }
  // Plus rien à reprendre (déjà branché, ou repris par l'autre) : le budget dit où en est la banque.
  return <Navigate to="/budget" replace />
}
