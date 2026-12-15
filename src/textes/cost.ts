import type { Phrase } from './budget'

// Ce que la session coûte, sur la liste (spec du monde Cuisiner, § 13), au mot près. Les montants et les jours arrivent écrits ;
// ce catalogue ne formate rien. Proposé : le nom de la liste, « Pour… », la réponse à « Non », et ce que disent un achat déjà
// rattaché, un achat qui n'est plus proposé et un envoi qui échoue.

/** « pour dimanche, pour lundi, ou pour aujourd'hui » */
const forDays = (days: readonly string[]) => {
  const each = days.map((day) => `pour ${day}`)
  return each.length < 2 ? each.join('') : `${each.slice(0, -1).join(', ')}, ou ${each.at(-1)}`
}

export const cost = {
  label: 'Les achats de la banque',
  today: 'aujourd’hui',
  yesterday: 'hier',
  tomorrow: 'demain',
  /** « **61,80 € hier :** c'était ces courses ? » ; le marchand n'est pas dit : l'API ne rend que son code. */
  question: (amount: string, day: string): Phrase => ({ strong: `${amount} ${day}\u202f:`, after: ' c’était ces courses\u202f?' }),
  yes: 'Oui',
  no: 'Non',
  /** « C'était pour dimanche, ou pour aujourd'hui ? » ; deux sessions du même jour : « C'était pour laquelle ? ». */
  whichSession: (days: readonly string[]) => (new Set(days).size < 2 ? 'C’était pour laquelle\u202f?' : `C’était ${forDays(days)}\u202f?`),
  /** « Pour dimanche » ; deux sessions du même jour se numérotent : « Pour aujourd'hui (2) ». */
  forSession: (day: string, rank: number | null) => `Pour ${day}${rank === null ? '' : ` (${rank})`}`,
  /** « **6,18 € de courses par part.** Courses : 324 € sur 500 ce mois-ci. » */
  perPart: (amount: string | null, approximate: boolean, post: { label: string; spent: string; planned: string } | null): Phrase => ({
    strong: amount === null ? 'C’est noté.' : `${approximate ? 'Environ ' : ''}${amount} de courses par part.`,
    after: post === null ? undefined : ` ${post.label}\u202f: ${post.spent} sur ${post.planned} ce mois-ci.`,
  }),
  refused: 'Noté\u202f: ce n’étaient pas ces courses.',
  alreadyLinked: 'Ces courses sont déjà rattachées à une session.',
  gone: 'Cet achat n’est plus proposé.',
  failed: 'Ce n’est pas parti. Réessaie.',
}
