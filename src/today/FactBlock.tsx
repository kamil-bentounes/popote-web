import type { Block } from '../api/ressources/assistant'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { BlockFrame } from './BlockFrame'
import { useBlockActions } from './useBlockActions'

const words = texts.popote.fact

/**
 * Un fait que Popote propose de retenir (« J'adore les courgettes, retiens-le ») : la bulle de sa réponse le dit, le bloc le fait
 * valider ou abandonner. Rien n'est retenu avant « Valider » ; « Non » l'abandonne. La conclusion de Popote vient ensuite dans le fil.
 */
export function FactBlock({ threadId, block }: { threadId: string; block: Block }) {
  const { validate, sending, busy, notice, lost, frame } = useBlockActions(threadId, block)
  const pending = block.state === 'pending' && !lost
  return (
    <BlockFrame ref={frame}>
      {notice !== null && (
        <p>
          <StrongPhrase phrase={notice} />
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="petit" busy={sending === 'valider'} pause={busy} disabled={!pending || !block.can_validate} onClick={() => validate(block)}>
          {words.validate}
        </Button>
        <Button size="petit" variant="blanc" busy={sending === 'abandonner'} pause={busy} disabled={!pending} onClick={() => validate(block, 'abandonner')}>
          {words.refuse}
        </Button>
      </div>
    </BlockFrame>
  )
}
