import type { Period } from '../../api/ressources/budget-setup'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { monthNumber } from '../calendar'

type Cycle = Exclude<Period, 'month'>
const LENGTH: Record<Cycle, number> = { quarter: 3, year: 12 }

const later = (month: string, offset: number) => ((monthNumber(month) - 1 + offset) % 12) + 1

/**
 * Les mois où peut tomber la prochaine d'une charge par trimestre ou par an (spec du monde Budget, § 5.2), dans l'ordre : le mois
 * courant du foyer (`month`, rendu par l'API) et les suivants du cycle. L'API ne garde du mois que sa place dans le cycle : proposer
 * « avr. » en décembre, par trimestre, ferait tomber la charge dès janvier.
 */
export function dueChoices(month: string, period: Cycle): { value: number; text: string }[] {
  const names = texts.line.months
  const start = monthNumber(month) - 1
  return [...names.slice(start), ...names.slice(0, start)].slice(0, LENGTH[period]).map((text, offset) => ({ value: later(month, offset), text }))
}

/**
 * Le mois de `dueChoices` qui tient la même place dans le cycle que `due` (1 à 12) : la même échéance, à venir. Rien à montrer pour
 * une charge par mois ou sans mois : `due` tel quel.
 */
export function upcomingDue(due: number | null, month: string, period: Period): number | null {
  if (due === null || period === 'month') return due
  const length = LENGTH[period]
  return later(month, (((due - monthNumber(month)) % length) + length) % length)
}
