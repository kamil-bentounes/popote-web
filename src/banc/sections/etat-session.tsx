import type { Section } from '../section'
import { SessionExpiree } from '../../etats/SessionExpiree'

/**
 * La session expirée (F21) ou fermée ailleurs : ce que « Entrer » montre sous son titre quand l'adresse porte `raison=expiree` ou
 * `raison=fermee`. Sans pendant dans `reference.html`.
 */
export const section: Section = {
  titre: 'Session expirée',
  colonne: 320,
  cas: [
    { legende: 'Ta session a expiré : la marmite inquiète et la phrase, dite par la seule région', rendu: <div className="scene scene--erreur"><SessionExpiree /></div> },
    { legende: 'Cet appareil a été déconnecté (fermée ailleurs) : même écran, sa phrase', rendu: <div className="scene scene--erreur"><SessionExpiree raison="fermee" /></div> },
  ],
}
