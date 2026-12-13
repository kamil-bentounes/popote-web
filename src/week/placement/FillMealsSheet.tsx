import { useState } from 'react'
import type { FillMeals } from '../../api/ressources/placement'
import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'

/**
 * « Je remplis quels repas ? » (§ 5.1), posée une fois : « Les soirs » cochée d'office, « Les midis » à côté. Sans aucun repas coché, il
 * n'y a rien à remplir : « C'est ça » ne se touche pas.
 */
export function FillMealsSheet({
  open,
  busy,
  failed,
  onChoose,
  onClose,
}: {
  open: boolean
  busy: boolean
  failed: boolean
  onChoose: (fillMeals: FillMeals) => void
  onClose: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title={texts.placement.fillMeals.title}>
      <FillMealsForm busy={busy} failed={failed} onChoose={onChoose} />
    </Sheet>
  )
}

function FillMealsForm({ busy, failed, onChoose }: { busy: boolean; failed: boolean; onChoose: (fillMeals: FillMeals) => void }) {
  const [dinner, setDinner] = useState(true)
  const [lunch, setLunch] = useState(false)
  const choices = [
    { name: texts.placement.fillMeals.dinners, checked: dinner, change: setDinner },
    { name: texts.placement.fillMeals.lunches, checked: lunch, change: setLunch },
  ]
  return (
    <form
      className="mt-3 flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        onChoose({ lunch, dinner })
      }}
    >
      {choices.map(({ name, checked, change }) => (
        <label key={name} className="bloc flex min-h-14 items-center gap-3 px-4 font-extrabold">
          <input type="checkbox" className="size-7 accent-menthe" checked={checked} onChange={(event) => change(event.target.checked)} />
          {name}
        </label>
      ))}
      <p className="text-note">{texts.placement.fillMeals.remember}</p>
      <output className="text-note">{failed ? texts.write.refused : ''}</output>
      <Button type="submit" busy={busy} disabled={!lunch && !dinner}>
        {texts.placement.fillMeals.confirm}
      </Button>
    </form>
  )
}
