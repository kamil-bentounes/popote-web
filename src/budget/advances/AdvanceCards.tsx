import { advanceCardsOf } from '../../api/ressources/budget-advances'
import type { BudgetState } from '../../api/ressources/budget'
import { advances as texts } from '../../textes/budget-advances'
import { Block } from '../../ui/Block'
import { formatAmount } from '../amount'
import { formatMonth } from '../calendar'
import { nameOf } from '../phrases'

/**
 * Les avances du mois sur l'écran Budget (spec du monde Budget, § 6) : une carte par personne qui a avancé, telle que B1 la rend.
 * « **Tu as avancé 102,40 €.** Décembre : 588,60 € à verser. » : le virement d'après vient de l'API, jamais d'une soustraction.
 */
export function AdvanceCards({ state }: { state: BudgetState }) {
  return (
    <>
      {advanceCardsOf(state).map((card) => {
        const month = formatMonth(card.next_month)
        return (
          <Block key={`${card.person.first_name ?? ''}-${String(card.person.is_me)}`} className="px-3.5 py-2.75 text-note">
            <strong>{texts.card.advanced(card.person.is_me ? null : nameOf(card.person), formatAmount(card.advanced.amount_cents))}</strong>
            {texts.card.next(month.charAt(0).toUpperCase() + month.slice(1), formatAmount(card.next_transfer.amount_cents))}
            {card.carried && texts.card.carried(formatAmount(card.carried.amount.amount_cents), formatMonth(card.carried.month))}
          </Block>
        )
      })}
    </>
  )
}
