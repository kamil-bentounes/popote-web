import { operations as texts } from '../../textes/budget-operations'
import { Button } from '../../ui/Button'

type Status = 'checking' | 'uncertain' | 'unverified' | 'refused' | 'final'

const TEXTS = {
  checking: texts.write.checking,
  uncertain: texts.write.uncertain,
  unverified: texts.write.uncertain,
  refused: texts.write.refused,
  final: texts.write.refused,
} satisfies Record<Status, string>

/**
 * La petite ligne d'une écriture (spec du monde Budget, § 18) : toujours posée, pour que chaque changement s'annonce. Hors ligne,
 * l'attente du réseau passe avant le reste : rejouer n'y changerait rien.
 */
export function WriteLine({
  name,
  pending,
  failure,
  onRetry,
  onVerify,
}: {
  name: string
  pending: boolean
  failure: Status | undefined
  onRetry: () => void
  onVerify: () => void
}) {
  const shown = pending ? undefined : failure
  return (
    <div data-write={name} className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <output className="text-note">{pending ? texts.write.pending : shown && TEXTS[shown]}</output>{' '}
      {(shown === 'uncertain' || shown === 'refused') && (
        <Button variant="jaune" size="petit" onClick={onRetry}>
          {texts.write.retry}
        </Button>
      )}
      {shown === 'unverified' && (
        <Button variant="jaune" size="petit" onClick={onVerify}>
          {texts.write.verify}
        </Button>
      )}
    </div>
  )
}
