import type { Section } from '../section'
import { ContenuReseau } from '../../etats/BandeauReseau'

/**
 * La perte de réseau (F21) : le bandeau seul, hors ligne (en ligne, il n'y a rien à voir : une région vide, ce que les tests prouvent).
 * Il s'affiche en haut de la coque, avant le contenu. Sans pendant dans `reference.html`.
 */
export const section: Section = {
  titre: 'Perte de réseau',
  colonne: 320,
  cas: [
    { legende: 'Plus de réseau : la phrase du bandeau, dite par sa région', rendu: <div className="scene scene--erreur"><ContenuReseau enLigne={false} /></div> },
    {
      legende: 'Plus de réseau, sur l’écran de cuisine (Cuisiner, § 19)',
      rendu: <div className="scene scene--erreur"><ContenuReseau enLigne={false} enCuisine /></div>,
    },
  ],
}
