import type { BugReportLine } from '../../api/ressources/bug-reports'
import { help } from '../../textes/help'

// `en-CA` écrit une date en `2026-11-15` : deux dates du même jour à Paris s'écrivent pareil.
const parisDay = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Paris' })
const dayAndMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' })

/** L'état d'un signalement et sa date (§ 10.2) : « reçu, aujourd’hui », « vu le 14 novembre », et « texte effacé » une fois effacé. */
export function statePhrase({ state, state_at }: Pick<BugReportLine, 'state' | 'state_at'>, textErased: boolean) {
  const at = new Date(state_at)
  const name = help.mine.states[state]
  const phrase = parisDay.format(at) === parisDay.format(new Date()) ? help.mine.today(name) : help.mine.on(name, dayAndMonth.format(at))
  return textErased ? help.mine.textErased(phrase) : phrase
}

/** Un signalement réparé que la personne n'a pas vu : la carte « Aide et bugs » porte son point vert. */
export const hasFixedUnseen = (pages: readonly { items: readonly BugReportLine[] }[]) => pages.some((page) => page.items.some((line) => line.fixed_unseen))
