import type { Section } from '../section'
import { Chargement } from '../../etats/Chargement'

/**
 * L'état de chargement d'une route (F19) : le texte, la région `status` et les squelettes aux couleurs du filet. Les squelettes pulsent
 * 5 fois (4,5 s) puis se posent, et ne bougent jamais en mouvement réduit. Sans pendant dans `reference.html`.
 */
export const section: Section = {
  titre: 'Chargement',
  colonne: 320,
  cas: [{ legende: 'Une route qui charge : « Un instant… » et des squelettes', rendu: <div className="scene"><Chargement /></div> }],
}
