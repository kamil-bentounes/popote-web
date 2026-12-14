import { useEffect, useRef, useState } from 'react'
import type { Block, BlockRefused, BlockValidated } from '../api/ressources/assistant'
import { patchRecurring } from '../api/ressources/budget-advances'
import { useWrite } from '../budget/advances/useWrite'
import { WriteLine } from '../budget/operations/WriteLine'
import { StrongPhrase } from '../budget/StrongPhrase'
import { inSentence } from '../budget/words'
import type { Phrase } from '../textes/budget'
import { advances as texts } from '../textes/budget-advances'
import { today } from '../textes/today'
import { Button } from '../ui/Button'
import { readMoney, type Money } from './money'
import { Segments } from './Segments'
import { useBlockActions } from './useBlockActions'

const words = texts.block

// Une dépense ou une avance notée change les postes, les virements, les avances : tout le budget se relit.
const WRITTEN = [['budget']]

type Advance = NonNullable<BlockValidated['advance']>

/**
 * Une dépense en liquide ou une avance que Popote a comprise (spec Budget § 9). La phrase est celle que le serveur a écrite d'après le
 * Budget (ce que doit le compte joint, le virement d'où il se retire) : l'écran ne calcule rien, et rien n'est noté avant « Valider ».
 * Une avance de son propre compte peut se faire rendre par le joint (« Me rembourser plutôt ») ; une dépense, ou une avance dite pour
 * l'autre, se corrige en la redisant : « Modifier » rend le champ (`onModify`). La conclusion de Popote vient ensuite dans le fil.
 */
export function MoneyBlock({ threadId, block, onModify }: { threadId: string; block: Block; onModify?: () => void }) {
  const money = readMoney(block.content)
  return (
    <div data-block className="flex flex-col gap-2.5">
      {money === null ? (
        <p>
          <StrongPhrase phrase={today.popote.recap.unreadable} />
        </p>
      ) : (
        <ReadableMoney threadId={threadId} block={block} money={money} onModify={onModify} />
      )}
    </div>
  )
}

function ReadableMoney({ threadId, block, money, onModify }: { threadId: string; block: Block; money: Money; onModify?: () => void }) {
  const explain = (refused: BlockRefused) => refusedPhrase(refused, money)
  const { validate, sending, busy, notice, lost, validated } = useBlockActions(threadId, block, { written: WRITTEN, explain })
  const pending = block.state === 'pending' && !lost
  const reimbursable = block.kind === 'avance' && money.paidByMe
  const advance = validated?.advance
  return (
    <>
      <p>
        <Segments segments={money.summary} />
      </p>
      {notice !== null && (
        <p>
          <StrongPhrase phrase={notice} />
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="petit" busy={sending === 'valider'} pause={busy} disabled={!pending || !block.can_validate} onClick={() => validate(block)}>
          {words.validate}
        </Button>
        {pending &&
          (reimbursable ? (
            <Button size="petit" variant="blanc" busy={sending === 'rembourser'} pause={busy} disabled={!block.can_validate} onClick={() => validate(block, 'rembourser')}>
              {words.reimburse}
            </Button>
          ) : (
            onModify && (
              <Button size="petit" variant="blanc" pause={busy} onClick={onModify}>
                {words.modify}
              </Button>
            )
          ))}
      </div>
      {advance && isRepeatable(block, advance) && <RepeatQuestion advance={advance} />}
    </>
  )
}

// « Je le refais chaque mois ? » ne se pose qu'après une avance de charges retirée de son propre virement (§ 9).
const isRepeatable = (block: Block, advance: Advance) => block.kind === 'avance' && advance.mode === 'deduct' && advance.state === 'confirmed' && advance.payer.is_me

// La ligne refusée se lit dans le bloc que le refus rapporte : c'est celui que le serveur a contrôlé.
function refusedPhrase({ refusal, reason, line, block }: BlockRefused, shown: Money): Phrase | undefined {
  if (refusal !== 'avance_refusee') return undefined
  const labels = readMoney(block?.content)?.labels ?? shown.labels
  const label = line === null ? null : (labels[line - 1] ?? null)
  if (reason === 'deja_passee' && label !== null) return words.refused.alreadyPassed(label, inSentence(label))
  if (reason === 'deja_avancee' && label !== null) return words.refused.alreadyAdvanced(label, inSentence(label))
  if (reason === 'budget_non_pose') return words.refused.budgetNotSet
  if (reason === 'place_sans_personne') return words.refused.emptySeat
  return words.refused.other
}

/** « Tant que ces prélèvements partent de ton compte, **je le refais chaque mois ?** » : seul « Oui » écrit quelque chose. */
function RepeatQuestion({ advance }: { advance: Advance }) {
  const [answer, setAnswer] = useState<Phrase | null>(null)
  const said = useRef<HTMLSpanElement>(null)
  const recurring = useWrite(
    `recurring-${advance.id}`,
    (input: Advance, key) => patchRecurring(input, true, key),
    () => setAnswer(texts.repeat.every),
  )
  useEffect(() => {
    if (answer) said.current?.focus()
  }, [answer])
  return (
    <>
      <p>
        <StrongPhrase phrase={texts.repeat.question} />
      </p>
      {answer === null && (
        <div className="flex flex-wrap gap-2">
          <Button size="petit" busy={recurring.busy} onClick={() => recurring.start(advance)}>
            {texts.repeat.yes}
          </Button>
          <Button variant="blanc" size="petit" pause={recurring.busy} onClick={() => setAnswer(texts.repeat.justOnce)}>
            {texts.repeat.once}
          </Button>
        </div>
      )}
      <WriteLine name={`recurring-${advance.id}`} pending={recurring.pending} failure={recurring.failure} onRetry={recurring.retry} onVerify={recurring.retry} />
      {/* Toujours posée, pour que la réponse s'annonce en arrivant ; le focus y va. */}
      <output className="block">
        {answer && (
          <span ref={said} tabIndex={-1}>
            <StrongPhrase phrase={answer} />
          </span>
        )}
      </output>
    </>
  )
}
