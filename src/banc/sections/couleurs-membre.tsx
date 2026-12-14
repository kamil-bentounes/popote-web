import type { Section } from '../section'
import { ColorPicker } from '../../ui/ColorPicker'
import { ColorPickerToTry } from '../Reglables'

const nothing = () => undefined

/** Le sélecteur des six couleurs de membre, ajouté au système par le monde « Foyer et réglages » (Q0) : sans pendant dans `reference.html`. */
export const section: Section = {
  titre: 'Sélecteur de couleurs',
  colonne: 320,
  cas: [
    { legende: 'Le ciel choisi, le menthe pris par Léa', rendu: <ColorPicker legend="La couleur de Sam" chosen="ciel" takenBy={{ menthe: 'Léa' }} onChoose={nothing} /> },
    { legende: 'Aucune choisie, le jaune pris par Sam', rendu: <ColorPicker legend="La couleur de Léa" chosen={undefined} takenBy={{ jaune: 'Sam' }} onChoose={nothing} /> },
    { legende: 'À essayer : au clavier comme au toucher', rendu: <ColorPickerToTry /> },
  ],
}
