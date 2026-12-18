import type { Phrase } from './budget'
import { dayLimitReached } from './cooking'

// « Scanner le ticket pour apprendre les prix » (spec du monde Cuisiner, § 13), au mot près. Les prix arrivent écrits ; ce catalogue
// ne formate rien. Proposé : la spec ne donne que le bouton, « à vérifier », « Enregistrer » ; le reste (la consigne de la photo,
// le décompte de la lecture, sa correction, ses refus et la fin) vient du prototype ou manque, et est demandé au propriétaire.

const toCheck = 'à vérifier'
const lines = (count: number) => (count === 1 ? '1 ligne reconnue.' : `${count} lignes reconnues.`)

export const receipt = {
  open: 'Scanner le ticket pour apprendre les prix',
  heading: 'Le ticket',
  back: 'Retour à la liste',
  take: { strong: 'Prends le ticket en photo,', after: ' bien à plat, tout entier.' } satisfies Phrase,
  takeButton: 'Prendre le ticket en photo',
  reading: 'Je lis le ticket…',
  /** « **4 lignes reconnues.** Une à vérifier. » */
  recap: (recognized: number, toCheck: number): Phrase => ({
    strong: recognized === 0 ? 'Aucune ligne reconnue.' : lines(recognized),
    after: toCheck === 0 ? undefined : toCheck === 1 ? ' Une à vérifier.' : ` ${toCheck} à vérifier.`,
  }),
  label: 'Les lignes du ticket',
  recognized: 'reconnue',
  toCheck,
  /** L'article de la liste que Popote rapproche de la ligne. */
  onTheList: (name: string) => `sur la liste\u202f: ${name}`,
  noPrice: 'sans prix',
  total: 'Total',
  totalOff: 'Le total ne tombe pas juste\u202f: à vérifier.',
  noTotal: 'Je n’ai pas lu le total\u202f: à vérifier.',
  unpriced: (count: number) => (count === 1 ? 'Une ligne n’a pas de prix\u202f: à vérifier.' : `${count} lignes n’ont pas de prix\u202f: à vérifier.`),
  /** Le nom d'une ligne du ticket : le geste, puis tout ce qu'elle montre (WCAG 2.5.3). */
  correct: (label: string, needsCheck: boolean, price: string) => `Corriger ${[label, ...(needsCheck ? [toCheck] : []), price].join(', ')}`,
  sheet: {
    title: 'Corriger la ligne',
    label: 'Ce qui est écrit',
    price: 'Prix',
    priceHelp: 'En euros, «\u00a0-0,50\u00a0» pour une remise\u202f; vide s’il n’y en a pas.',
    noLabel: 'Écris ce que dit la ligne.',
    badPrice: 'Un prix comme «\u00a02,95\u00a0», entre -999,99 et 999,99.',
    submit: 'Valider',
    remove: 'Retirer la ligne',
  },
  save: 'Enregistrer',
  saved: 'Enregistré',
  /** Proposé : l'estimation d'une liste ne lit que le prix d'un aliment reconnu ; la bulle ne promet que ce que les listes apprennent. */
  savedSaid: (learned: 'all' | 'some' | 'none'): Phrase => ({
    strong: 'C’est noté.',
    after:
      learned === 'all'
        ? ' Ces prix serviront aux prochaines listes.'
        : learned === 'some'
          ? ' Les prix des articles reconnus serviront aux prochaines listes.'
          : undefined,
  }),
  photo: {
    unreadable: 'Je n’arrive pas à ouvrir cette image. Choisis une photo du ticket.',
    tooHeavy: 'Cette photo est trop lourde, même réduite. Reprends-la, ou choisis-en une autre.',
  },
  failure: {
    illegible: { strong: 'Je n’arrive pas à lire ce ticket.', after: ' Reprends la photo, bien à plat.' } satisfies Phrase,
    quotaExhausted: { strong: 'Plus de ticket ce mois-ci\u202f:', after: ' ça repart le 1er.' } satisfies Phrase,
    assistantLimited: dayLimitReached,
    unavailable: { strong: 'Je n’ai pas réussi à lire.', after: ' Réessaie dans un instant.' } satisfies Phrase,
  },
  /** Proposé : Popote se repose (P9) ; la photo s'éteint jusqu'à son retour, un ticket déjà lu se corrige et s'enregistre. */
  resting: { strong: 'Je me repose.', after: ' Le ticket se lira à mon retour.' } satisfies Phrase,
  retry: 'Réessayer',
  changed: 'Le ticket a changé ailleurs\u202f: je l’ai relu.',
  gone: 'Ce ticket lu n’existe plus\u202f: reprends la photo.',
  failed: 'Ce n’est pas parti. Réessaie.',
}
