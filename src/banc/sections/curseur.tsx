import type { Section } from '../section'
import { Block } from '../../ui/Block'
import { Slider } from '../../ui/Slider'
import { SliderToTry } from '../Reglables'

const energy = {
  name: 'Énergie',
  hint: 'par jour',
  unit: 'kcal',
  spokenUnit: 'kilocalories par jour',
  min: 1200,
  max: 4000,
  step: 50,
  outOfRangeMessage: 'Entre 1 200 et 4 000 kcal.',
} as const

/** Le curseur à poignée, ajouté au système par le monde « Foyer et réglages » (Q0) : sans pendant dans `reference.html`. */
export const section: Section = {
  titre: 'Curseur à poignée',
  colonne: 320,
  cas: [
    { legende: 'Énergie : la poignée, les flèches et le champ', rendu: <Block className="px-4 py-3"><SliderToTry {...energy} value={2200} /></Block> },
    {
      legende: 'Protéines, en ciel',
      rendu: (
        <Block className="px-4 py-3">
          <SliderToTry name="Protéines" hint="par jour" unit="g" spokenUnit="grammes par jour" value={160} min={40} max={250} step={5} outOfRangeMessage="Entre 40 et 250 g." tone="ciel" />
        </Block>
      ),
    },
    {
      legende: 'Refusé par le serveur',
      rendu: <Block className="px-4 py-3"><Slider {...energy} value={1200} error={energy.outOfRangeMessage} onChange={() => undefined} /></Block>,
    },
  ],
}
