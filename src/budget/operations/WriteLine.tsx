import { operations as texts } from '../../textes/budget-operations'
import { Button } from '../../ui/Button'

type Status = 'checking' | 'uncertain' | 'unverified' | 'refused' | 'final' | 'taken'

const TEXTS = {
  checking: texts.write.checking,
  uncertain: texts.write.uncertain,
  unverified: texts.write.uncertain,
  refused: texts.write.refused,
  final: texts.write.refused,
} satisfies Record<Exclude<Status, 'taken'>, string>

/**
 * La petite ligne d'une écriture (spec du monde Budget, § 18) : toujours posée, pour que chaque changement s'annonce. Hors ligne,
 * l'attente du réseau passe avant le reste : rejouer n'y changerait rien. `taken` dit, par `said`, le choix déjà noté par un autre geste.
 */
export function WriteLine({
  name,
  pending,
  failure,
  said,
  onRetry,
  onVerify,
}: {
  name: string
  pending: boolean
  failure: Status | undefined
  said?: string
  onRetry: () => void
  onVerify: () => void
}) {
  const shown = pending ? undefined : failure
  // Un seul bouton, de « Vérifier » à « Réessayer » en passant par la relecture : le même nœud garde le focus du geste.
  const retrying = shown === 'uncertain' || shown === 'refused'
  const verifying = shown === 'unverified' || shown === 'checking'
  return (
    <div data-write={name} className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <output className="text-note">{pending ? texts.write.pending : shown === 'taken' ? said : shown && TEXTS[shown]}</output>{' '}
      {(retrying || verifying) && (
        <Button variant="jaune" size="petit" busy={shown === 'checking'} onClick={retrying ? onRetry : onVerify}>
          {retrying ? texts.write.retry : texts.write.verify}
        </Button>
      )}
    </div>
  )
}
