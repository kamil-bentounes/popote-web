import type { Section } from '../section'
import { CodeCells } from '../../ui/CodeCells'

/** Les trois états des cases du code de `reference.html` (section « Champ et cases de code »), fusionnés avec le champ par leur `reference`. */
export const section: Section = {
  reference: 'Champ et cases de code',
  cas: [
    { legende: 'En cours de saisie', reference: 'En cours de saisie', rendu: <CodeCells label="Ton code" defaultValue="482" /> },
    { legende: 'Juste', reference: 'Juste', rendu: <CodeCells label="Ton code" etat="juste" defaultValue="482913" /> },
    // Le tremblement se joue au montage : le banc le montre une fois au chargement (la comparaison fige les animations).
    { legende: 'Faux : les cases tremblent une fois', reference: 'Faux', rendu: <CodeCells label="Ton code" etat="faux" defaultValue="135790" /> },
  ],
}
