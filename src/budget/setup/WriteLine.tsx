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
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 pt-1">
      <output className="text-note">{pending ? texts.write.pending : status && LINE_TEXTS[status]}</output>
      {shown && (status === 'uncertain' || status === 'refused') && (
        <Button variant="jaune" size="petit" onClick={() => writes.retry(shown)}>
          {texts.write.retry}
        </Button>
      )}
      {shown && status === 'unverified' && (
        <Button variant="jaune" size="petit" onClick={() => writes.verify(shown)}>
          {texts.write.verify}
        </Button>
      )}
    </div>
  )
}
