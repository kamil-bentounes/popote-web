import type { Section } from '../section'
import { SceneCielInquiete } from '../SceneCielInquiete'
import { SceneQuiFete } from '../SceneQuiFete'

/**
 * La section « Décor, bulle, entrée d'écran, confettis » de `reference.html`, portée en entier : la scène où le bouton fête (le soleil, le sol, la
 * marmite, sa bulle, l'entrée d'écran et les confettis réunis) et la variante ciel où la marmite s'inquiète. Les sections « Décor », « Bulle »,
 * « Entrée d'écran » et « La marmite » montrent chaque pièce seule ; celle-ci les montre ensemble, comme la référence.
 */
export const section: Section = {
  titre: 'Décor, bulle, entrée d’écran, confettis',
  reference: 'Décor, bulle, entrée d’écran, confettis',
  colonne: 320,
  cas: [
    { legende: 'Touche le bouton : confettis et joie', reference: 'Touche le bouton : confettis et joie', rendu: <SceneQuiFete /> },
    { legende: 'Soleil ciel', reference: 'Soleil ciel', rendu: <SceneCielInquiete /> },
  ],
}
