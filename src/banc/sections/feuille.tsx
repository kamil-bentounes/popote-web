import type { Section } from '../section'
import { FeuilleQuiMonte } from '../FeuilleQuiMonte'

/**
 * La feuille est du mouvement et un dialogue modal : la comparaison avec `reference.html` (qui ne la montre pas) ne la voit pas, et elle ne
 * s'ouvre que par un geste. Ici, un bouton l'ouvre, pour que `e2e/feuille.spec.ts` joue le glissement, le piège de focus, Échap et le fond.
 */
export const section: Section = {
  titre: 'Feuille',
  cas: [{ legende: 'Un bouton l’ouvre ; Échap ou le fond la redescendent avant de la fermer', rendu: <FeuilleQuiMonte /> }],
}
