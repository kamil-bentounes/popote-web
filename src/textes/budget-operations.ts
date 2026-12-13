// Les phrases de l'écran « À ranger » (spec du monde Budget, § 8), au mot près. Les montants et les jours arrivent déjà écrits
// (`src/budget/amount.ts`, `src/budget/calendar.ts`) : ce catalogue ne formate rien.
import type { Phrase } from './budget'

const plurals = new Intl.PluralRules('fr')
const isOne = (count: number) => plurals.select(count) === 'one'

/** « de Sam », « d’Ana » : l'élision devant une voyelle. */
const of = (word: string) => (/^[aeiouàâäéèêëîïôöùûü]/i.test(word) ? `d’${word}` : `de ${word}`)

export const operations = {
  heading: 'À ranger',
  backToBudget: 'Retour au budget',
  /** Le nombre se voit seul dans sa pastille ; le mot se dit au lecteur d'écran. */
  countUnit: (count: number) => (isOne(count) ? 'opération' : 'opérations'),
  /** Ce que dit la bulle avant la réponse (comme « Je lis le budget… »). */
  loading: 'Je lis les opérations…',
  listHeading: 'Les opérations à ranger',

  bubble: {
    look: { before: 'Regarde si j’ai bon. Touche une étiquette pour la corriger.', strong: '' } satisfies Phrase,
    understood: (who: string, label: string): Phrase => ({ strong: 'Compris.', after: ` ${who}, c’est ${label} : je m’en souviens.` }),
    /** La spec nomme toujours le tiers ; sans lui, la phrase s'en passe. */
    understoodWithoutName: { strong: 'Compris.', after: ' Je m’en souviens.' } satisfies Phrase,
    /** « Un virement à M. Martin : je ne devine pas. » (§ 8) ; sans tiers connu, « Je ne devine pas. ». */
    question: (about: string | null): Phrase => ({
      before: about === null ? 'Je ne devine pas. ' : `${about} : je ne devine pas. `,
      strong: 'C’était pour quoi ?',
    }),
    transferTo: (who: string) => `Un virement à ${who}`,
    transferFrom: (who: string) => `Un virement ${of(who)}`,
    ready: { strong: 'Tout a son étiquette.', after: ' Tu valides ?' } satisfies Phrase,
    /** Plus rien à ranger : la phrase de l'écran Budget (§ 6). */
    nothing: { strong: 'Tout est rangé.' } satisfies Phrase,
  },

  label: {
    estimated: 'estimé',
    fixedCharge: 'charge du mois',
    unknown: 'À toi de dire',
    transferOf: (name: string) => `Le virement ${of(name)}`,
    advanceRefund: 'Remboursement d’avance',
    leftoverTake: 'Reprise du reste',
    notShared: 'Pas une dépense à deux',
    /** Le virement d'un compte perso vers le joint (§ 7), dit tel quel sous les deux onglets de « Mon compte ». */
    transferToJoint: 'Virement vers le compte joint',
    unplanned: 'Pas prévu',
    other: 'Autre',
    /** Le nom d'un poste ou d'une charge manque (une charge retirée depuis) : l'étiquette se dit quand même. */
    unnamed: 'Sans nom',
  },

  /** Un crédit est dit « reçu » au lecteur d'écran (§ 8) ; le « + » ne s'entend pas. */
  received: (amount: string) => `reçu : ${amount}`,
  validated: 'validée',
  choices: 'Les étiquettes possibles',
  choicesLoading: 'Je cherche les étiquettes…',
  choicesFailed: 'Je n’arrive pas à lire les étiquettes.',
  pendingAtBank: (count: number) =>
    isOne(count)
      ? 'Une autre opération est en attente chez ta banque : je te la montre quand elle est passée.'
      : `${count} autres opérations sont en attente chez ta banque : je te les montre quand elles sont passées.`,
  stillToSay: (count: number) => `Encore ${count} à dire`,
  validateAll: 'Tout valider',
  latestHeading: 'Les dernières opérations',

  /** Les trois cas d'une écriture (§ 18), jamais confondus. */
  write: {
    pending: 'En attente.',
    checking: 'Je vérifie…',
    uncertain: 'Pas sûr que ce soit noté.',
    verify: 'Vérifier',
    refused: 'Pas noté.',
    retry: 'Réessayer',
  },
} as const
