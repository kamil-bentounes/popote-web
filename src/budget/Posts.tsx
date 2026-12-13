import { useId } from 'react'
import type { BudgetState } from '../api/ressources/budget'
import { budget as texts } from '../textes/budget'
import { Block } from '../ui/Block'
import { Gauge } from '../ui/Gauge'
import { formatAmount, formatNumber } from './amount'
import { inSentence } from './words'

type Amount = BudgetState['posts'][number]['spent']

/** Les postes du mois, leur jauge, et la ligne des charges fixes qui tombent ce mois (spec du monde Budget, § 6). */
export function Posts({ state }: { state: BudgetState }) {
  const headingId = useId()
  if (state.posts.length === 0 && state.fixed.total === 0) return null
  return (
    <Block as="section" aria-labelledby={headingId} className="px-3.5 pt-1.25 pb-2.5">
      <h2 id={headingId} className="sr-seul">
        {texts.posts.heading}
      </h2>
      {state.posts.length > 0 && (
        <ul>
          {state.posts.map((post) => (
            <PostRow key={post.charge_id} label={post.label} spent={post.spent} planned={post.planned} overBy={post.over_by} />
          ))}
        </ul>
      )}
      {state.fixed.total > 0 && (
        <p className="mt-1.5 flex items-baseline justify-between gap-2 border-t-[2.5px] border-filet pt-1.5 text-note">
          <span>{fixedLabels(state.fixed.items)}</span>
          <span className="titre whitespace-nowrap">{texts.posts.fixedPassed(state.fixed.passed, state.fixed.total)}</span>
        </p>
      )}
    </Block>
  )
}

/**
 * Un poste et sa jauge : le dépensé sur le prévu, « dépassé de » au-delà. Le reste ne se dit que là où l'écran le montre (« Mon
 * compte », § 8.1) ; les postes du foyer le taisent.
 */
export function PostRow({ label, spent, planned, overBy, remaining }: { label: string; spent: Amount; planned: Amount; overBy: Amount | null; remaining?: Amount }) {
  return (
    <li className="pt-1 pb-0.5">
      <p className="mb-0.5 flex items-baseline justify-between gap-2 text-effet">
        <span>{label}</span>
        <span className="titre whitespace-nowrap">{texts.posts.spentOfPlanned(formatNumber(spent.amount_cents), formatAmount(planned.amount_cents))}</span>
      </p>
      <Gauge name={label} value={share(spent.amount_cents, planned.amount_cents)} tone={overBy === null ? 'ciel' : 'tomate'} className="h-3.25" />
      {overBy !== null && <p className="text-pastille text-erreur">{texts.posts.overBy(formatAmount(overBy.amount_cents))}</p>}
      {overBy === null && remaining !== undefined && <p className="text-pastille texte-doux">{texts.posts.remaining(formatAmount(remaining.amount_cents))}</p>}
    </li>
  )
}

/** La part dépensée, en pour cent ; un poste prévu à 0 € et entamé est plein. La jauge borne au-delà de 100. */
function share(spentCents: number, plannedCents: number): number {
  if (plannedCents === 0) return spentCents > 0 ? 100 : 0
  return (spentCents / plannedCents) * 100
}

/** « Électricité, internet, assurance » : une liste en phrase ; un sigle (« EDF ») garde ses capitales. */
function fixedLabels(items: BudgetState['fixed']['items']): string {
  return items.map((item, index) => (index === 0 ? item.label : inSentence(item.label))).join(', ')
}
