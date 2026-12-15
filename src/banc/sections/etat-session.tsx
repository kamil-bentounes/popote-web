import type { Section } from '../section'
import { SessionExpiree } from '../../etats/SessionExpiree'

/**
 * La session expirée (F21), fermée ailleurs ou d'un compte supprimé : ce que « Entrer » montre sous son titre quand l'adresse porte
 * `raison=expiree`, `raison=fermee` ou `raison=supprime`. Sans pendant dans `reference.html`.
 */
export const section: Section = {
  titre: 'Session expirée',
  colonne: 320,
  cas: [
    { legende: 'Ta session a expiré : la marmite inquiète et la phrase, dite par la seule région', rendu: <div className="scene scene--erreur"><SessionExpiree /></div> },
    { legende: 'Cet appareil a été déconnecté (fermée ailleurs) : même écran, sa phrase', rendu: <div className="scene scene--erreur"><SessionExpiree raison="fermee" /></div> },
    { legende: 'Ce compte a été supprimé (la réponse de la suppression perdue) : même écran, sa phrase', rendu: <div className="scene scene--erreur"><SessionExpiree raison="supprime" /></div> },
  ],
}
