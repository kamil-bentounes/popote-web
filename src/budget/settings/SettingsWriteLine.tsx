import { budgetSetup } from '../../textes/budget-setup'
import { Button } from '../../ui/Button'
import type { SettingsWriteState, WriteFailure } from './useSettingsWrite'

const texts = budgetSetup.write

const LINE_TEXTS = {
  checking: texts.checking,
  uncertain: texts.uncertain,
  unverified: texts.uncertain,
  refused: texts.refused,
  final: texts.refused,
} satisfies Record<WriteFailure<unknown>['status'], string>

/**
 * La petite ligne d'une écriture des réglages (§ 18), toujours posée pour que chaque changement s'annonce. Un refus pour de bon
 * n'a pas de « Réessayer » : l'écran montre déjà ce que l'API garde, et c'est à la personne de redécider.
 */
export function SettingsWriteLine<Send>({ write, onRetry }: { write: SettingsWriteState<Send>; onRetry: (send: Send) => void }) {
  // Hors ligne, l'attente du réseau passe avant tout le reste : rejouer n'y changerait rien.
  const shown = write.pending ? null : write.failure
  const status = shown?.status
  // Un seul bouton, de « Vérifier » à « Réessayer » en passant par la relecture : le même nœud garde le focus du geste.
  const retrying = status === 'uncertain' || status === 'refused'
  const verifying = status === 'unverified' || status === 'checking'
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
      <output className="text-note">{write.pending ? texts.pending : status && LINE_TEXTS[status]}</output>
      {shown && (retrying || verifying) && (
        <Button variant="jaune" size="petit" busy={status === 'checking'} onClick={() => (retrying ? onRetry(shown.send) : write.verify())}>
          {retrying ? texts.retry : texts.verify}
        </Button>
      )}
    </div>
  )
}
