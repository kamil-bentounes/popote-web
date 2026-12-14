import { useNavigate } from '@tanstack/react-router'
import type { Block, BlockRefused } from '../api/ressources/assistant'
import { setupOptions } from '../api/ressources/budget-setup'
import { formatAmount } from '../budget/amount'
import { StrongPhrase } from '../budget/StrongPhrase'
import type { Phrase } from '../textes/budget'
import { budgetSetup } from '../textes/budget-setup'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { BlockFrame, UnreadableBlock } from './BlockFrame'
import { readCharges, type DeclaredCharge } from './charges'
import { useBlockActions } from './useBlockActions'

const words = texts.popote.charges
const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' })

// Posées, les charges sont dans le brouillon : l'écran « Poser le budget » le relit et coche leurs pastilles.
const WRITTEN = [setupOptions.queryKey]

/**
 * Les charges dites dans la barre (spec Budget § 5.2) : une ligne chacune, telle que le serveur l'a rangée, et « Tout valider », qui
 * les pose toutes ou aucune. Une charge illisible n'est pas montrée, pour ne jamais en poser une que la personne n'a pas lue ; un nom
 * de charge est une donnée, montrée telle quelle. Une charge déjà dite à un autre montant se corrige sur l'écran de la mise en place,
 * où mène le bloc (`onGo` : la feuille se ferme).
 */
export function ChargesBlock({ threadId, block, onGo }: { threadId: string; block: Block; onGo?: () => void }) {
  const charges = readCharges(block.content)
  return charges === null ? <UnreadableBlock /> : <ReadableCharges threadId={threadId} block={block} charges={charges} onGo={onGo} />
}

function ReadableCharges({ threadId, block, charges, onGo }: { threadId: string; block: Block; charges: DeclaredCharge[]; onGo?: () => void }) {
  const explain = (refused: BlockRefused) => refusedPhrase(refused, charges)
  const { validate, busy, notice, lost, refusal, frame } = useBlockActions(threadId, block, { written: WRITTEN, explain })
  const navigate = useNavigate()
  const pending = block.state === 'pending' && !lost

  function correct() {
    onGo?.()
    void navigate({ to: '/budget/poser' })
  }

  return (
    <BlockFrame ref={frame}>
      <p>
        <StrongPhrase phrase={words.heading} />
      </p>
      <ul className="flex flex-col gap-1.5">
        {charges.map((charge, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- les lignes d'une version du bloc ne bougent pas ; le serveur n'en donne pas d'identité
          <li key={index}>{lineOf(charge)}</li>
        ))}
      </ul>
      {notice !== null && (
        <p>
          <StrongPhrase phrase={notice} />
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="petit" busy={busy} disabled={!pending || !block.can_validate} onClick={() => validate(block)}>
          {texts.popote.recap.validate}
        </Button>
        {refusal?.reason === 'charge_existe' && (
          <Button size="petit" variant="blanc" pause={busy} onClick={correct}>
            {words.refused.correct}
          </Button>
        )}
      </div>
    </BlockFrame>
  )
}

function lineOf({ label, amountCents, period, dueMonth, scope }: DeclaredCharge): string {
  const due = dueMonth === null ? null : monthName.format(Date.UTC(2000, dueMonth - 1))
  return words.line(label, formatAmount(amountCents), budgetSetup.summary.per[period], due, budgetSetup.pill[scope])
}

// La ligne refusée se lit dans le bloc que le refus rapporte : c'est celui que le serveur a contrôlé.
function refusedPhrase({ refusal, reason, line, block }: BlockRefused, shown: readonly DeclaredCharge[]): Phrase | undefined {
  if (refusal !== 'charges_refusees' || line === null) return undefined
  const refused = (readCharges(block?.content) ?? shown)[line - 1]
  if (refused === undefined) return undefined
  if (reason === 'charge_existe') return words.refused.exists(refused.label)
  if (reason === 'budget_deja_pose') return words.refused.posed
  return words.refused.other(refused.label)
}
