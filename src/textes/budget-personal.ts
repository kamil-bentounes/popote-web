// Les phrases de « Mon compte » (spec du monde Budget, § 8.1). Les montants et les jours arrivent déjà écrits : ce catalogue ne
// formate rien.
import type { Phrase } from './budget'
import { of } from './week'

const plurals = new Intl.PluralRules('fr')

const notTheHousehold = ' Rien de tout ça ne touche au budget du foyer.'

export const budgetPersonal = {
  heading: 'Mon compte',
  /** Seul le compte de l'autre est branché : l'écran dit à qui il est. */
  partnerHeading: (name: string) => `Le compte ${of(name)}`,
  backToBudget: 'Retour au budget',
  loading: 'Je lis le mois perso…',
  owners: 'À qui est le compte',
  me: 'Moi',
  bubble: { strong: 'Voilà ton mois perso.', after: notTheHousehold } satisfies Phrase,
  partnerBubble: (name: string): Phrase => ({ strong: `Voilà le mois perso ${of(name)}.`, after: notTheHousehold }),
  /** L'avatar du titulaire, sur chaque ligne de son compte, tel que le lit un lecteur d'écran. */
  accountOf: (name: string) => `compte ${of(name)}`,
  themes: 'Par thème',
  expected: 'Pas encore passé',
  per: { month: '', quarter: ' par trimestre', year: ' par an' },
  unplanned: 'Pas prévu',
  unplannedCount: (count: number) => (plurals.select(count) === 'one' ? `${count} opération` : `${count} opérations`),
}
