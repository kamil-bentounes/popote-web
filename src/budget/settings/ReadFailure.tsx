import { budgetSettings } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'

/** Une ligne des réglages que l'API n'a pas rendue : elle le dit, et se relit à la demande. */
export function ReadFailure({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p>{text}</p>
      <Button variant="jaune" size="petit" onClick={onRetry}>
        {budgetSettings.retry}
      </Button>
    </div>
  )
}
