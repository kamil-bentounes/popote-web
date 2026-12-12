import type { Section } from '../section'
import { Block } from '../../ui/Block'
import { Switch } from '../../ui/Switch'
import { SwitchToTry } from '../Reglables'

const nothing = () => undefined

/** L'interrupteur, ajouté au système par le monde « Foyer et réglages » (Q0) : sans pendant dans `reference.html`. */
export const section: Section = {
  titre: 'Interrupteur',
  colonne: 320,
  cas: [
    {
      legende: 'Éteint',
      rendu: <Block className="px-4"><Switch label="Frigo" description="Les lasagnes de demain dorment encore au congélo." checked={false} onToggle={nothing} onCancel={nothing} /></Block>,
    },
    {
      legende: 'Allumé',
      rendu: <Block className="px-4"><Switch label="Budget" description="Le mois prochain frappe à la porte : prépare ton virement, Sam." checked onToggle={nothing} onCancel={nothing} /></Block>,
    },
    {
      legende: 'En attente : « Annuler »',
      rendu: <Block className="px-4"><Switch label="Popote et le foyer" description="Léa a rejoint le foyer : bienvenue à la table !" checked pending onToggle={nothing} onCancel={nothing} /></Block>,
    },
    {
      legende: 'Désactivé',
      rendu: <Block className="px-4"><Switch label="Popote parle" description="Pas disponible sur cet appareil." checked={false} disabled onToggle={nothing} onCancel={nothing} /></Block>,
    },
    { legende: 'À essayer : il bascule au clavier', rendu: <Block className="px-4"><SwitchToTry /></Block> },
  ],
}
