import type { Block, BlockRefused } from '../api/ressources/assistant'
import { setupOptions } from '../api/ressources/budget-setup'
import { formatAmount } from '../budget/amount'
import { StrongPhrase } from '../budget/StrongPhrase'
import type { Phrase } from '../textes/budget'
import { budgetSetup } from '../textes/budget-setup'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { readCharges, type DeclaredCharge } from './charges'
import { useBlockActions } from './useBlockActions'

const words = texts.popote.charges
const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' })

// Posées, les charges sont dans le brouillon : l'écran « Poser le budget » le relit et coche leurs pastilles.
const WRITTEN = [setupOptions.queryKey]

/**
 * Les charges dites dans la barre (spec Budget § 5.2) : une ligne chacune, telle que le serveur l'a rangée, et « Tout valider », qui
 * les pose toutes ou aucune. Une charge illisible n'est pas montrée, pour ne jamais en poser une que la personne n'a pas lue ; un nom
 * de charge est une donnée, montrée telle quelle.
 */
export function ChargesBlock({ threadId, block }: { threadId: string; block: Block }) {
  const charges = readCharges(block.content)
  return (
    <div data-block className="flex flex-col gap-2.5">
      {charges === null ? (
        <p>
          <StrongPhrase phrase={texts.popote.recap.unreadable} />
        </p>
      ) : (
        <ReadableCharges threadId={threadId} block={block} charges={charges} />
      )}
    </div>
  )
}

function ReadableCharges({ threadId, block, charges }: { threadId: string; block: Block; charges: DeclaredCharge[] }) {
  const explain = (refused: BlockRefused) => refusedPhrase(refused, charges)
  const { validate, busy, notice, lost } = useBlockActions(threadId, block, { written: WRITTEN, explain })
  const pending = block.state === 'pending' && !lost
  return (
    <>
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
      </div>
    </>
  )
}

function lineOf({ label, amountCents, period, dueMonth, scope }: DeclaredCharge): string {
  const due = dueMonth === null ? null : monthName.format(Date.UTC(2000, dueMonth - 1))
  return words.line(label, formatAmount(amountCents), budgetSetup.summary.per[period], due, budgetSetup.pill[scope])
}

// La ligne refusée se lit dans le bloc que le refus rapporte : c'est celui que le serveur a contrôlé.
function refusedPhrase({ refusal, refusedLine, block }: BlockRefused, shown: readonly DeclaredCharge[]): Phrase | undefined {
  if (refusal !== 'charges_refusees' || refusedLine === null) return undefined
  const refused = (readCharges(block?.content) ?? shown)[refusedLine.line - 1]
  if (refused === undefined) return undefined
  if (refusedLine.reason === 'charge_existe') return words.refused.exists(refused.label)
  if (refusedLine.reason === 'budget_deja_pose') return words.refused.posed
  return words.refused.other(refused.label)
}
