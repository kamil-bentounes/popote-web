import type { Section } from '../section'
import { Block } from '../../ui/Block'
import { ImageFieldToTry } from '../Reglables'

/** Le champ d'une image, ajouté au système par le monde « Foyer et réglages » (Q0) : sans pendant dans `reference.html`. */
export const section: Section = {
  titre: 'Champ d’image',
  colonne: 320,
  cas: [
    { legende: 'Sans image : le choix s’ouvre', rendu: <Block className="px-4 py-3"><ImageFieldToTry /></Block> },
    { legende: 'L’image choisie, montrée et retirable', rendu: <Block className="px-4 py-3"><ImageFieldToTry withImage /></Block> },
  ],
}
