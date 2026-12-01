import { unites } from '../textes/limite'

const pluriels = new Intl.PluralRules('fr')

const unite = (nombre: number, nom: 'seconde' | 'minute' | 'heure') =>
  `${nombre} ${unites[nom][pluriels.select(nombre) === 'one' ? 'one' : 'other']}`

const deux = (grand: string, petit: string, petitNombre: number) => (petitNombre === 0 ? grand : `${grand} ${unites.et} ${petit}`)

/**
 * Une attente en mots : « 30 secondes », « 1 minute et 30 secondes », « 1 heure et 20 minutes ». Jamais plus de deux unités. Dès une
 * heure on compte en minutes, arrondies au-dessus : on ne promet pas une attente plus courte que la vraie (l'API bloque certains codes
 * jusqu'à 24 h : amendement A1 du plan).
 */
export function dureeLisible(secondes: number): string {
  if (secondes < 60) return unite(secondes, 'seconde')
  if (secondes < 3600) {
    const minutes = Math.floor(secondes / 60)
    const reste = secondes % 60
    return deux(unite(minutes, 'minute'), unite(reste, 'seconde'), reste)
  }
  const minutesTotales = Math.ceil(secondes / 60)
  const heures = Math.floor(minutesTotales / 60)
  const minutes = minutesTotales % 60
  return deux(unite(heures, 'heure'), unite(minutes, 'minute'), minutes)
}
