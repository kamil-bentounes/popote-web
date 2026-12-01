import type { Section } from '../section'
import { ContenuLimite } from '../../etats/TropDeDemandes'
import { limite } from '../../textes/limite'
import { LinkButton } from '../../ui/LinkButton'

// Le contenu pur, à un `restant` figé : le vrai écran décompte, et un banc qui bouge ne se compare ni ne se photographie.
const scene = (restant: number) => (
  <div className="scene scene--erreur">
    <ContenuLimite restant={restant} reessayer={() => undefined} retour={<LinkButton>{limite.retourAccueil}</LinkButton>} />
  </div>
)

/**
 * L'écran « trop de demandes » (F20) : le contenu seul, en scène, à un instant du décompte (le vrai décompte est dans les tests). La
 * marmite dort ; « Réessayer » attend (`aria-disabled`, il reste focalisable) jusqu'à zéro. Sans pendant dans `reference.html`.
 */
export const section: Section = {
  titre: 'Trop de demandes',
  colonne: 320,
  cas: [
    { legende: 'Trente secondes à attendre : « Réessayer » patiente', rendu: scene(30) },
    { legende: 'Une seconde au singulier, la dernière avant le feu vert', rendu: scene(1) },
    { legende: 'Une attente de plus d’une minute : minutes et secondes, en mots', rendu: scene(90) },
    { legende: 'L’API a bloqué le code pour la journée : vingt-quatre heures, en mots', rendu: scene(86_400) },
    { legende: 'À zéro : « Tu peux réessayer », le bouton se réveille', rendu: scene(0) },
  ],
}
