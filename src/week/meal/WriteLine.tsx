import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'

/** Une écriture de la semaine (un changement de repas, une réponse du rattrapage) et son échec. */
interface Write<Failure> {
  pending: boolean
  busy: boolean
  failure: Failure | null
  retry: (failed: Failure) => void
}

/** L'écriture qui n'est pas notée : en attente du réseau, issue inconnue (à rejouer à l'identique), ou refusée. */
export function WriteLine<Failure extends { status: 'uncertain' | 'refused' }>({ change }: { change: Write<Failure> }) {
  const shown = change.pending ? null : change.failure
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <output className="text-note">{change.pending ? texts.write.pending : shown === null ? '' : texts.write[shown.status]}</output>
      {shown?.status === 'uncertain' && (
        <Button variant="jaune" size="petit" busy={change.busy} onClick={() => change.retry(shown)}>
          {texts.write.retry}
        </Button>
      )}
    </div>
  )
}
