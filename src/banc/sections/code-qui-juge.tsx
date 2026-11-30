import type { Section } from '../section'
import { CODE_JUSTE, CodeQuiJuge } from '../CodeQuiJuge'

/**
 * Les cases du code qui jugent ce qu'on tape : le tremblement est du mouvement (Motion), que la comparaison avec `reference.html` (qui le capture
 * posé) ne voit pas, et il ne se rejoue que si l'on tape. Sans pendant dans la référence.
 */
export const section: Section = {
  titre: 'Code qui juge',
  cas: [{ legende: `Tape ${CODE_JUSTE} : juste ; tout autre code : faux, et les cases tremblent`, rendu: <CodeQuiJuge /> }],
}
