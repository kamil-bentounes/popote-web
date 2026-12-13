import type { CSSProperties } from 'react'
import type { Section } from '../section'

const sur = (fond: string, texte?: string): CSSProperties => ({ background: `var(--color-${fond})`, color: texte === undefined ? undefined : `var(--color-${texte})` })

// [légende, rendu] : le blanc n'est permis que sur les deux foncées et sur la nuit de l'écran de cuisine (règle 3 du système).
const NUANCES: Array<[string, CSSProperties]> = [
  ['crème', sur('creme')], ['papier', sur('papier')], ['encre', sur('encre', 'papier')], ['menthe', sur('menthe')],
  ['jaune', sur('jaune')], ['tomate', sur('tomate')], ['ciel', sur('ciel')], ['rose', sur('rose')],
  ['tomate foncée', sur('tomate-fonce', 'papier')], ['ciel foncé', sur('ciel-fonce', 'papier')], ['menthe pâle', sur('menthe-pale')],
  ['jaune pâle', sur('jaune-pale')], ['rose pâle', sur('rose-pale')], ['tomate pâle', sur('tomate-pale')],
  ['lilas pâle', sur('lilas-pale')], ['ciel pâle', sur('ciel-pale')],
  ['nuit', sur('nuit', 'papier')], ['texte sur la nuit', sur('nuit', 'nuit-texte')],
  ['place vide sur la nuit', { ...sur('nuit', 'nuit-discret'), border: 'var(--trait) dashed var(--color-nuit-trait)' }],
]

export const section: Section = {
  reference: 'Couleurs',
  colonne: 150,
  cas: NUANCES.map(([legende, style]) => ({
    legende,
    reference: legende, // la pastille de la référence a pour légende son texte
    rendu: (
      <div className="nuance" style={style}>
        {legende}
      </div>
    ),
  })),
}
