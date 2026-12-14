import type { Segment } from '../api/ressources/assistant'

/*
 * La charge d'un bloc `depense` ou `avance` (`popote-api`, `ia/gabarits_argent.py`, `MoneyContent`), relue comme celle d'un réglage :
 * une phrase mal formée, et le bloc n'est ni montré ni validable, pour ne jamais faire noter une somme que la personne n'a pas lue. Le
 * serveur écrit toute la phrase d'après le Budget ; le front n'en lit que ce qui choisit les boutons et le nom des lignes, pour dire
 * laquelle un refus vise.
 */

export interface Money {
  summary: Segment[]
  /** Payée de mon compte et dite par moi : seule celle-là peut se faire rendre par le compte joint. */
  paidByMe: boolean
  /** Le nom de chaque ligne, dans l'ordre du serveur (un refus la désigne par son rang). */
  labels: (string | null)[]
}

export function readMoney(content: unknown): Money | null {
  const summary = field(content, 'summary')
  const lines = field(content, 'lines')
  if (!Array.isArray(summary) || summary.length === 0 || !summary.every(isSegment) || !Array.isArray(lines)) return null
  return {
    summary,
    paidByMe: field(field(content, 'payer'), 'is_me') === true && field(content, 'state') === 'confirmed',
    labels: lines.map((line) => {
      const label = field(line, 'label')
      return typeof label === 'string' ? label : null
    }),
  }
}

const field = (value: unknown, name: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined)

const isSegment = (value: unknown): value is Segment => (field(value, 't') === 'txt' || field(value, 't') === 'gras') && typeof field(value, 'v') === 'string'
