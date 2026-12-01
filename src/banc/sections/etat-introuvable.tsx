import type { Section } from '../section'
import { ContenuIntrouvable } from '../../etats/NonTrouvee'
import { etats } from '../../textes/etats'
import { LinkButton } from '../../ui/LinkButton'

/**
 * La page « introuvable » (F19) : le contenu seul, en scène (la vraie est dans la coque). Une page, non une alerte : elle n'annonce rien.
 * Sans pendant dans `reference.html`.
 */
export const section: Section = {
  titre: 'Page introuvable',
  colonne: 320,
  cas: [{ legende: 'Une adresse inconnue : le titre, la phrase et le retour', rendu: <div className="scene scene--erreur"><ContenuIntrouvable retour={<LinkButton>{etats.retourAccueil}</LinkButton>} /></div> }],
}
