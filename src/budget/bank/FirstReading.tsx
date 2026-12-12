import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { ErreurApi } from '../../api/erreurs'
import { nouvelleCle } from '../../api/idempotence'
import { bankConnectionsOptions, readingOptions, startReading, type Reading } from '../../api/ressources/budget-bank'
import type { Phrase } from '../../textes/budget'
import { budgetBank as texts } from '../../textes/budget-bank'
import { Block } from '../../ui/Block'
import { Gauge } from '../../ui/Gauge'
import { formatInstantDay } from '../calendar'
import { BankLayout, StepTitle } from './BankLayout'

export interface ReadingTarget {
  connectionId: string
  /** `null` : la connexion en lecture ne dit pas son compte (repris après un rechargement) ; l'API lit alors le joint. */
  accountId: string | null
}

const POLL_MS = 1500
const FINISHED: ReadonlySet<Reading['outcome']> = new Set(['ok', 'partial'])

type Phase = { kind: 'reading' } | { kind: 'read'; count: number } | { kind: 'connected' } | { kind: 'failed' }

/**
 * L'étape 6 : la première lecture du compte choisi (90 jours), avec son avancement, puis le nombre d'opérations lues. La lecture est
 * demandée une fois, avec un identifiant tiré ici ; si elle tourne encore, l'écran la relit. Déjà en cours (lancée par l'API ou avant
 * un rechargement : `409 lecture_en_cours`), l'écran suit la connexion jusqu'à ce qu'elle soit branchée. Après un renouvellement
 * (`renewedUntil`, la fin du nouvel accès), la lecture finie dit « C'est reparti ! » (§ 11.4).
 */
export function FirstReading({ target, focus, renewedUntil }: { target: ReadingTarget; focus: boolean; renewedUntil: string | null }) {
  const queryClient = useQueryClient()
  const [attempt] = useState(() => ({ id: crypto.randomUUID(), key: nouvelleCle() }))
  const start = useMutation({
    mutationFn: () => startReading({ id: attempt.id, connection_id: target.connectionId, account_id: target.accountId }, attempt.key),
  })
  const { mutate } = start
  // Une seule demande, même quand React monte l'écran deux fois (mode strict).
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    mutate()
  }, [mutate])

  const running = start.data?.outcome === 'running'
  const polled = useQuery({
    ...readingOptions(attempt.id),
    enabled: running,
    refetchInterval: (query) => (query.state.data === undefined || query.state.data.outcome === 'running' ? POLL_MS : false),
  })
  const elsewhere = start.error instanceof ErreurApi && start.error.status === 409
  const connections = useQuery({
    ...bankConnectionsOptions,
    enabled: elsewhere,
    refetchInterval: (query) => (query.state.data?.items.find((item) => item.id === target.connectionId)?.state === 'reading' ? POLL_MS : false),
  })

  const phase = phaseOf(polled.data ?? start.data, start.isError && !elsewhere, elsewhere ? connections.data?.items.find((item) => item.id === target.connectionId)?.state : undefined)
  const finished = phase.kind !== 'reading'
  useEffect(() => {
    // L'écran Budget relira son état : la banque y est maintenant branchée.
    if (finished) void queryClient.invalidateQueries({ queryKey: ['budget'], exact: true })
  }, [finished, queryClient])

  return (
    <BankLayout bubble={bubbleOf(phase, renewedUntil)} worried={phase.kind === 'failed'}>
      <StepTitle focus={focus}>{texts.reading.stepTitle}</StepTitle>
      <Block className="flex flex-col gap-2 px-3.5 py-3">
        {phase.kind === 'reading' ? (
          <>
            <p className="titre text-libelle">{texts.reading.progress}</p>
            {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- `<progress>` ne prend pas l'allure de `.jauge` ; sans `aria-valuenow`, la barre dit une durée inconnue */}
            <div role="progressbar" aria-label={texts.reading.progress} className="jauge h-3.25">
              <span className="squelette block h-full w-full rounded-none" />
            </div>
          </>
        ) : phase.kind === 'read' ? (
          <>
            <p className="titre text-libelle">{texts.reading.read(phase.count)}</p>
            <Gauge name={texts.reading.read(phase.count)} value={100} tone="ciel" className="h-3.25" />
          </>
        ) : (
          <p className="titre text-libelle">{texts.reading.connectedLine}</p>
        )}
      </Block>
      {finished && (
        <Link to="/budget" className="bouton">
          {texts.reading.seeBudget}
        </Link>
      )}
    </BankLayout>
  )
}

function bubbleOf(phase: Phase, renewedUntil: string | null): Phrase {
  switch (phase.kind) {
    case 'reading':
      return texts.reading.bubble
    case 'failed':
      return texts.reading.failed
    case 'read':
    case 'connected':
      if (renewedUntil !== null) return texts.reading.renewed(formatInstantDay(renewedUntil))
      return phase.kind === 'read' ? texts.reading.done(phase.count) : texts.reading.connected
  }
}

function phaseOf(reading: Reading | undefined, failed: boolean, connectionState: string | undefined): Phase {
  if (reading !== undefined && reading.outcome !== 'running') return FINISHED.has(reading.outcome) ? { kind: 'read', count: reading.new_operations } : { kind: 'failed' }
  if (failed) return { kind: 'failed' }
  if (connectionState === undefined || connectionState === 'reading') return { kind: 'reading' }
  return connectionState === 'connected' ? { kind: 'connected' } : { kind: 'failed' }
}
