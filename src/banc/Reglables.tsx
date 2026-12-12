import { useState } from 'react'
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
