/**
 * Ce que lisent les lecteurs d'écran là où le système dit l'état par la forme ou la couleur seule (WCAG 1.4.1) : une étape de suivi
 * faite, à venir ou manquée, ce qu'une ligne d'effet fait de ce dont elle parle. Le texte est posé dans un `.sr-seul`, à côté du dessin.
 */
export const etatsVisuels = {
  etape: {
    /** Lue après le nom de l'étape (« Envoyée, faite »). */
    faite: ', faite',
    aVenir: ', à venir',
    manquee: ', manquée',
  },
  effet: {
    /** Lus avant la phrase (« Disparaît : tes objectifs disparaissent. »). */
    perd: 'Disparaît\u202f: ',
    reste: 'Reste\u202f: ',
    change: 'Change\u202f: ',
  },
} as const
