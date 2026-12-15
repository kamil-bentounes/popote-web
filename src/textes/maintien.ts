const pluriels = new Intl.PluralRules('fr')
const secondes = new Intl.NumberFormat('fr')

/** Les phrases du bouton à maintenir : l'indication (lue comme description), ce que dit la région d'annonce, et la consigne de la preuve d'identité. */
export const maintien = {
  /** « Maintiens appuyé 2 secondes pour confirmer » : la durée suit celle du composant, jamais une valeur écrite ici. */
  indication: (dureeMs: number): string => {
    const duree = dureeMs / 1000
    const unite = pluriels.select(duree) === 'one' ? 'seconde' : 'secondes'
    return `Maintiens appuyé ${secondes.format(duree)} ${unite} pour confirmer`
  },
  enCours: 'Continue de maintenir',
  relache: 'Relâché\u202f: rien n’a été fait',
  /** Dit par le libellé du bouton armé ET par la région d'annonce : la même phrase, pour tout le monde. */
  arme: 'Appuie encore pour confirmer',
  fait: 'C’est fait',
  preuveRequise: 'Confirme ton identité d’abord',
} as const
