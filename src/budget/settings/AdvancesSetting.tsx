import { useBudgetSettings, type BudgetSettings } from '../../api/ressources/budget-settings'
import { budget } from '../../textes/budget'
import { budgetSettings } from '../../textes/budget-settings'
import { ReadFailure } from './ReadFailure'

const texts = budgetSettings.advances

/** « 3 charges payées par Sam, chaque mois » pour chaque place qui en paie, la sienne d'abord. */
function linesOf(settings: BudgetSettings): { seatId: string; text: string }[] {
  return settings.seats
    .filter((seat) => seat.recurring_advance_charges > 0)
    .toSorted((first, second) => Number(second.person?.is_me ?? false) - Number(first.person?.is_me ?? false))
    .map((seat) => ({ seatId: seat.seat_id, text: texts.paidBy(seat.recurring_advance_charges, seat.person?.first_name ?? budget.partnerWithoutName) }))
}

/**
 * La ligne « Avances » (spec du monde Budget, § 12) : les charges à deux que chacun paie lui-même chaque mois, par une avance qui se
 * répète. Elle les compte seulement : l'API ne liste pas encore les avances répétées, et sans elles on ne peut en arrêter aucune.
 */
export function AdvancesSetting() {
  const { data: settings, isError, refetch } = useBudgetSettings()
  if (settings === undefined) return isError ? <ReadFailure text={texts.failed} onRetry={() => void refetch()} /> : null
  const lines = linesOf(settings)
  if (lines.length === 0) return <p>{texts.none}</p>
  return (
    <ul className="flex flex-col">
      {lines.map((line) => (
        <li key={line.seatId}>{line.text}</li>
      ))}
    </ul>
  )
}
