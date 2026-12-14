import type { Segment } from '../../api/ressources/assistant'
import { today as texts } from '../../textes/today'

// Les seuls mots qui répondent à « Je valide ? » (spec § 7) : toute autre phrase part comme un message.
const YES = new Set(['oui', 'valide', 'c’est bon'])
const NO = new Set(['non', 'change'])

/** La réponse à la question de Popote : `yes` valide, `no` rouvre l'écoute pour corriger. */
export type Answer = 'yes' | 'no'

/** La réponse que dit `text` ; `null`, ce n'en est pas une. */
export function heardAnswer(text: string): Answer | null {
  const said = text
    .trim()
    .toLocaleLowerCase('fr')
    .replaceAll("'", '’')
    .replace(/[\s.!?…]+$/u, '')
  if (YES.has(said)) return 'yes'
  if (NO.has(said)) return 'no'
  return null
}

// Un montant : le symbole, ou le mot, de l'euro.
const MONEY = /€|\beuros?\b|\bEUR\b/iu

/** Ce que la voix dit d'une réponse : son texte ; mais un montant d'argent n'est jamais dit, Popote l'affiche (spec § 7). */
export function spokenText(segments: Segment[]): string {
  const text = segments.map((segment) => segment.v).join('')
  return MONEY.test(text) ? texts.voice.shown : text
}
