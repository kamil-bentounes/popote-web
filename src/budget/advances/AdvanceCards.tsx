import type { BudgetState } from '../../api/ressources/budget'
import { advances as texts } from '../../textes/budget-advances'
import { Block } from '../../ui/Block'
import { formatAmount } from '../amount'
import { formatMonth } from '../calendar'
import { nameOf } from '../phrases'

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/**
 * Les avances du mois sur l'écran Budget (spec du monde Budget, § 6) : une carte par personne qui a avancé, telle que B1 la rend.
 * « **Tu as avancé 102,40 €.** Décembre : 588,60 € à verser. » : le virement d'après vient de l'API, jamais d'une soustraction ; celui
 * de l'autre se dit « son virement », qu'on ne le lise pas comme le sien. Des avances qui se font toutes rembourser n'en retirent rien,
 * et la carte le tait.
 */
export function AdvanceCards({ state }: { state: BudgetState }) {
  return (
    <>
      {state.advances.map(({ person, advanced, next_month: month, next_transfer: transfer }) => (
        <Block key={`${person.first_name ?? ''}-${String(person.is_me)}`} className="px-3.5 py-2.75 text-note">
          <strong>{texts.card.advanced(person.is_me ? null : nameOf(person), formatAmount(advanced.amount_cents))}</strong>
          {month !== null &&
            transfer !== null &&
            (person.is_me ? texts.card.next(capitalized(formatMonth(month)), formatAmount(transfer.amount_cents)) : texts.card.partnerNext(formatMonth(month), formatAmount(transfer.amount_cents)))}
        </Block>
      ))}
    </>
  )
}
