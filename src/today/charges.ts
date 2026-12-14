/*
 * La charge d'un bloc `charges` (`popote-api`, `ia/blocs.py`, `DeclaredCharges`) : les charges dites dans la barre, posées toutes
 * ensemble à la validation, ou aucune. Elle est relue champ par champ, et une charge mal formée n'est pas montrée du tout : en montrer
 * une partie, ce serait poser des charges que la personne n'a pas vues. Le Budget contrôle de nouveau chaque ligne à la validation.
 */

export type Period = 'month' | 'quarter' | 'year'

export interface DeclaredCharge {
  label: string
  theme: number
  amountCents: number
  period: Period
  /** Le mois de la prochaine échéance, de 1 à 12, pour une charge qui ne tombe pas chaque mois. */
  dueMonth: number | null
  /** À deux, ou à la personne qui parle : jamais à l'autre. */
  scope: 'shared' | 'mine'
}

const THEMES = 7
const PERIODS: readonly Period[] = ['month', 'quarter', 'year']
const SCOPES: readonly DeclaredCharge['scope'][] = ['shared', 'mine']

export function readCharges(content: unknown): DeclaredCharge[] | null {
  const lines = field(content, 'lines')
  if (!Array.isArray(lines) || lines.length === 0) return null
  const charges = lines.map(chargeOf)
  return charges.every((charge) => charge !== null) ? charges : null
}

function chargeOf(value: unknown): DeclaredCharge | null {
  const label = field(value, 'label')
  const theme = field(value, 'theme')
  const amountCents = field(value, 'amount_cents')
  const period = field(value, 'period')
  const dueMonth = field(value, 'due_month')
  const scope = field(value, 'scope')
  if (typeof label !== 'string' || label.trim() === '') return null
  if (!isBetween(theme, 1, THEMES) || !isBetween(amountCents, 1, Number.MAX_SAFE_INTEGER)) return null
  if (!PERIODS.includes(period as Period) || !SCOPES.includes(scope as DeclaredCharge['scope'])) return null
  // Une échéance pour une charge trimestrielle ou annuelle, et pour elle seule.
  if (period === 'month' ? dueMonth !== null : !isBetween(dueMonth, 1, 12)) return null
  return { label, theme, amountCents, period: period as Period, dueMonth: dueMonth as number | null, scope: scope as DeclaredCharge['scope'] }
}

const field = (value: unknown, name: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined)

const isBetween = (value: unknown, low: number, high: number): value is number => Number.isSafeInteger(value) && (value as number) >= low && (value as number) <= high
