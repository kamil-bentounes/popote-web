import type { Section } from '../section'
import { CodeCells } from '../../ui/CodeCells'

/**
 * Chaque contrôle de couleur du système, avec la classe qui lui pose son anneau de focus (encre de 4 px cerné de jaune).
 * `e2e/banc.base.spec.ts` y passe au clavier et mesure l'anneau dessiné par Chromium : un test de feuille de style ne voit
 * pas qu'une règle de couche supérieure ou un `box-shadow` d'un autre composant le recouvre.
 */
export const section: Section = {
  titre: 'Anneaux de focus',
  cas: [
    { legende: 'Bouton', rendu: <button type="button" className="bouton">Continuer</button> },
    { legende: 'Champ', rendu: <div className="champ"><label htmlFor="champ-focus">Ton e-mail</label><input id="champ-focus" type="email" /></div> },
    { legende: 'Lien', rendu: <button type="button" className="lien">Annuler</button> },
    { legende: 'Cases du code', rendu: <CodeCells label="Ton code" /> },
    { legende: 'Avatar', rendu: <button type="button" className="avatar avatar--menthe" aria-label="Léa">L</button> },
    { legende: 'Place libre', rendu: <button type="button" className="avatar avatar--libre" aria-label="Inviter quelqu’un">+</button> },
  ],
}
