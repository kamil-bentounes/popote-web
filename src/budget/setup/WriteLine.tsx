import { budgetSetup as texts } from '../../textes/budget-setup'
import { Button } from '../../ui/Button'
import type { Failure } from './useDraftWrites'
import type { DraftWrites } from './send'

const LINE_TEXTS = {
  checking: texts.write.checking,
  uncertain: texts.write.uncertain,
  unverified: texts.write.uncertain,
  refused: texts.write.refused,
  invalid: '',
} satisfies Record<Failure['status'], string>

/** La petite ligne d'une écriture (§ 18) : toujours posée, pour que chaque changement s'annonce. */
export function WriteLine({ writes, failure, pending = false }: { writes: DraftWrites; failure: Failure | undefined; pending?: boolean }) {
  // Hors ligne, l'attente du réseau passe avant tout le reste : rejouer n'y changerait rien.
  const shown = pending ? undefined : failure
  const status = shown?.status
  // Un seul bouton, de « Vérifier » à « Réessayer » en passant par la relecture : le même nœud garde le focus du geste.
  const retrying = status === 'uncertain' || status === 'refused'
  const verifying = status === 'unverified' || status === 'checking'
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pt-1">
      <output className="text-note">{pending ? texts.write.pending : status && LINE_TEXTS[status]}</output>
      {shown && (retrying || verifying) && (
        <Button variant="jaune" size="petit" busy={status === 'checking'} onClick={() => (retrying ? writes.retry(shown) : writes.verify(shown))}>
          {retrying ? texts.write.retry : texts.write.verify}
        </Button>
      )}
    </div>
  )
}
