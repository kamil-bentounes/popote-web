import { useState } from 'react'
import { ColorPicker } from '../ui/ColorPicker'
import { ImageField } from '../ui/ImageField'
import type { MemberTone } from '../ui/memberTone'
import { Slider, type SliderProps } from '../ui/Slider'
import { Switch } from '../ui/Switch'

/** Un interrupteur à essayer : la « réponse de l'API » arrive aussitôt, pour qu'un test le bascule au clavier et à la souris. */
export function SwitchToTry() {
  const [checked, setChecked] = useState(false)
  return <Switch label="Semaine" description="Ta semaine est toute blanche, Sam. Un coup de baguette ?" checked={checked} onToggle={setChecked} onCancel={() => undefined} />
}

/** Un curseur à essayer : la poignée, les flèches et le champ changent la même valeur. */
export function SliderToTry(props: Omit<SliderProps, 'onChange'>) {
  const [value, setValue] = useState(props.value)
  return <Slider {...props} value={value} onChange={setValue} />
}

/** Un sélecteur de couleurs à essayer : la couleur touchée devient la choisie, sauf le menthe, pris par Léa. */
export function ColorPickerToTry() {
  const [chosen, setChosen] = useState<MemberTone>('jaune')
  return <ColorPicker legend="La couleur de Sam" chosen={chosen} takenBy={{ menthe: 'Léa' }} onChoose={setChosen} />
}

// Six bandes aux couleurs de membre (PNG de 240 × 150) : une image que le banc montre sans rien aller chercher.
const STRIPES_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAPAAAACWCAIAAABvmpKCAAACQklEQVR42u3SQQ2AMBQFsCkCBUhAGuG+cJuIOQAH2Pm44F2aVEJb3UvE+o6I/aiIOp+MvkXMqyKa0EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgsttNBCCy200EILLbTQQgst9B8+lVjwyvzqwIkAAAAASUVORK5CYII='

const stripes = () => new File([Uint8Array.from(atob(STRIPES_PNG), (character) => character.charCodeAt(0))], 'bandes.png', { type: 'image/png' })

/** Un champ d'image à essayer : il prend l'image choisie et la rend à « Retirer » ; `withImage` l'ouvre déjà rempli. */
export function ImageFieldToTry({ withImage = false }: { withImage?: boolean }) {
  const [file, setFile] = useState(() => (withImage ? stripes() : null))
  return (
    <ImageField
      chooseLabel="Joindre une capture"
      removeLabel="Retirer l’image"
      previewLabel="La capture que Sam joint"
      accept="image/jpeg,image/png"
      file={file}
      onChoose={(files) => setFile(files[0] ?? null)}
      onRemove={() => setFile(null)}
    />
  )
}
