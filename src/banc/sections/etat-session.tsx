import type { Section } from '../section'
import { SessionExpiree } from '../../etats/SessionExpiree'

/**
 * La session expirée (F21) : ce que « Entrer » montre sous son titre quand l'adresse porte `raison=expiree`. Sans pendant dans `reference.html`.
 */
export const section: Section = {
  titre: 'Session expirée',
  colonne: 320,
  cas: [{ legende: 'Ta session a expiré : la marmite inquiète et la phrase, dite par la seule région', rendu: <div className="scene scene--erreur"><SessionExpiree /></div> }],
}
