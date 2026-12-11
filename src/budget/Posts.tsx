import { useId } from 'react'
import type { BudgetState } from '../api/ressources/budget'
import { budget as texts } from '../textes/budget'
import { Block } from '../ui/Block'
import { Gauge } from '../ui/Gauge'
import { formatAmount, formatNumber } from './amount'

type Post = BudgetState['posts'][number]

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
            <PostRow key={post.charge_id} post={post} />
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

function PostRow({ post }: { post: Post }) {
  return (
    <li className="pt-1 pb-0.5">
      <p className="mb-0.5 flex items-baseline justify-between gap-2 text-effet">
        <span>{post.label}</span>
        <span className="titre whitespace-nowrap">
          {texts.posts.spentOfPlanned(formatNumber(post.spent.amount_cents), formatAmount(post.planned.amount_cents))}
        </span>
      </p>
      <Gauge name={post.label} value={share(post)} tone={post.over_by === null ? 'ciel' : 'tomate'} className="h-3.25" />
      {post.over_by !== null && <p className="text-pastille text-erreur">{texts.posts.overBy(formatAmount(post.over_by.amount_cents))}</p>}
    </li>
  )
}

/** La part dépensée, en pour cent ; un poste prévu à 0 € et entamé est plein. La jauge borne au-delà de 100. */
function share(post: Post): number {
  if (post.planned.amount_cents === 0) return post.spent.amount_cents > 0 ? 100 : 0
  return (post.spent.amount_cents / post.planned.amount_cents) * 100
}

/** « Électricité, internet, assurance » : une liste en phrase ; un sigle (« EDF ») garde ses capitales. */
function fixedLabels(items: BudgetState['fixed']['items']): string {
  return items.map((item, index) => (index === 0 || isAcronym(item.label) ? item.label : lowerFirst(item.label))).join(', ')
}

function isAcronym(label: string): boolean {
  const [word = ''] = label.split(' ')
  return word.length > 1 && word === word.toUpperCase()
}

function lowerFirst(label: string): string {
  return label.charAt(0).toLowerCase() + label.slice(1)
}
