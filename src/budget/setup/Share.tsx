import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { bankConnectionsOptions, isInPlace } from '../../api/ressources/budget-bank'
import type { Setup } from '../../api/ressources/budget-setup'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { Button } from '../../ui/Button'
import { send, type DraftWrites } from './send'
import { Parts, RuleChoices, Sliders } from './ShareParts'
import { SHARE } from './useDraftWrites'
import type { ShareChoice } from './useShareChoice'
import { WriteLine } from './WriteLine'

/**
 * La carte du partage (§ 5.4) : la règle, et pour « Autre » les deux curseurs liés ; la barre, ce que chacun verse et la part de son
 * salaire, puis la somme sur le compte joint, tels que l'API les rend. « C'est bon » choisit la règle, à la version des parts
 * affichées, puis pose le budget : on ne valide que des montants rendus pour les pourcentages affichés. Posé, il dit ce que chacun
 * verse, la part de l'autre restant à confirmer tant qu'il ne l'a pas acceptée (§ 12.1), puis propose l'étape Banque (§ 5.5) : brancher
 * le compte joint, ou « Plus tard ». Un compte joint déjà en place (un budget reposé après une pause) mène seulement au budget, comme
 * tant que les accès ne sont pas lus.
 */
export function Share({ setup, writes, choice, focus, onPosed }: { setup: Setup; writes: DraftWrites; choice: ShareChoice; focus: boolean; onPosed: () => void }) {
  const id = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focus) headingRef.current?.focus()
  }, [focus])

  const posed = setup.state === 'posed'
  const connections = useQuery({ ...bankConnectionsOptions, enabled: posed })
  const bankStep = connections.data?.items.every((connection) => connection.account_use !== 'joint' || !isInPlace(connection)) ?? false
  // « C'est bon » part avec la pose : le focus passe au titre de l'étape Banque (§ 18), ou à « Voir le budget » sans elle ; il suit
  // quand l'étape Banque remplace « Voir le budget ».
  const bankHeading = useRef<HTMLHeadingElement>(null)
  const seeBudget = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (posed && document.activeElement === document.body) (bankHeading.current ?? seeBudget.current)?.focus()
  }, [posed, bankStep])
  const failure = writes.failureOf(SHARE)
  const sharedCount = setup.charges.filter((charge) => charge.scope === 'shared').length
  const { rule, shown } = choice
  const confirm = () => {
    if (rule === null) return
    send(writes, { kind: 'share', rule, customBps: choice.customBps, planVersion: setup.plan_version }, true, (_charge, version) => {
      // La règle trouvée déjà notée (une réponse perdue) ne dit pas sa version : la pose attend un nouvel appui.
      if (version !== undefined) writes.write({ kind: 'validate', planVersion: version, key: nouvelleCle() }, onPosed)
    })
  }
  return (
    <section aria-labelledby={`${id}-heading`} className="bloc flex flex-col gap-3 px-3 pt-2.5 pb-3">
      <h2 id={`${id}-heading`} ref={headingRef} tabIndex={-1} className="sr-seul">
        {texts.share.heading}
      </h2>
      {!posed && <RuleChoices choice={choice} hiddenLegend />}
      {!posed && rule === 'custom' && <Sliders places={setup.places} first={choice.first} onChange={choice.setFirst} />}
      <Parts places={setup.places} choice={choice} toConfirm={posed} sharedCount={sharedCount} />
      {posed && bankStep ? (
        <>
          <h2 ref={bankHeading} tabIndex={-1} className="sr-seul">
            {texts.share.bankHeading}
          </h2>
          <Link to="/budget/banque" className="bouton self-stretch">
            {texts.share.connectBank}
          </Link>
          <Link to="/budget" className="lien self-center py-2 text-bouton">
            {texts.share.later}
          </Link>
        </>
      ) : posed ? (
        <Link ref={seeBudget} to="/budget" className="bouton self-stretch">
          {texts.share.seeBudget}
        </Link>
      ) : (
        <>
          <Button busy={writes.busy(SHARE)} pause={rule === null || choice.calculating || shown === undefined} onClick={confirm}>
            {texts.share.confirm}
          </Button>
          {failure?.status === 'invalid' && (
            <p role="alert" className="text-note text-erreur">
              {texts.share.incomplete}
            </p>
          )}
          <WriteLine writes={writes} failure={failure} pending={writes.pending} />
        </>
      )}
    </section>
  )
}
