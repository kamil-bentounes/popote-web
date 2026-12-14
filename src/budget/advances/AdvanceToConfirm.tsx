import { useQueryClient } from '@tanstack/react-query'
import { postCancellation, postConfirmation, type AdvanceToConfirm as Advance } from '../../api/ressources/budget-advances'
import type { Phrase } from '../../textes/budget'
import { advances as texts } from '../../textes/budget-advances'
import { Button } from '../../ui/Button'
import { formatAmount } from '../amount'
import { operations } from '../../textes/budget-operations'
import { nameOf } from '../phrases'
import { StrongPhrase } from '../StrongPhrase'
import { useWrite } from './useWrite'

/**
 * Dans la bulle de l'écran Budget : une avance que l'autre a dite pour moi (spec du monde Budget, § 9). Rien ne change pour moi
 * avant ma réponse ; « Oui » la confirme, « Non » l'annule (seul le payeur confirme : c'est moi). L'état du budget se relit ensuite.
 */
export function AdvanceToConfirm({ advance, onAnswered }: { advance: Advance; onAnswered: (said: Phrase) => void }) {
  const queryClient = useQueryClient()
  const answer = useWrite(
    `answer-${advance.id}`,
    (yes: boolean, key) => (yes ? postConfirmation(advance.id, key) : postCancellation(advance.id, key)),
    (_done, yes) => {
      onAnswered(yes ? texts.confirm.confirmed : texts.confirm.refused)
      void queryClient.invalidateQueries({ queryKey: ['budget'] })
    },
  )
  return (
    <>
      <StrongPhrase phrase={texts.confirm.question(nameOf(advance.said_by), advance.lines.map(({ label }) => label).join(', '), formatAmount(advance.total.amount_cents))} />{' '}
      <span className="mt-2 flex flex-wrap gap-2">
        <Button variant="jaune" size="petit" busy={answer.busy} onClick={() => answer.start(true)}>
          {texts.confirm.yes}
        </Button>{' '}
        <Button variant="blanc" size="petit" busy={answer.busy} onClick={() => answer.start(false)}>
          {texts.confirm.no}
        </Button>
      </span>
      {/* La ligne d'écriture (§ 18), en ligne : la bulle est un paragraphe. */}
      <span className="mt-1 flex flex-wrap items-center gap-2">
        <output className="text-note">
          {answer.pending ? operations.write.pending : answer.failure && (answer.failure === 'uncertain' ? operations.write.uncertain : operations.write.refused)}
        </output>
        {!answer.pending && (answer.failure === 'uncertain' || answer.failure === 'refused') && (
          <Button variant="jaune" size="petit" onClick={answer.retry}>
            {operations.write.retry}
          </Button>
        )}
      </span>
    </>
  )
}
