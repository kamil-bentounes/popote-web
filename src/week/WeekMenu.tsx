import { useRef, useState } from 'react'
import { week as texts } from '../textes/week'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import { FillMealsSettingSheet } from './placement/FillMealsSheet'
import type { Placement } from './placement/usePlacement'

/**
 * « … » (§ 5.1) : ce qui ne se demande pas tous les jours. « Les repas à remplir » ouvre sa feuille une fois celle-ci redescendue : un
 * dialogue à la fois, et le focus revient au bouton « … » à chaque fermeture. « Replace le reste » relance le placement sur les repas
 * encore vides ; il attend qu'une écriture du placement ait fini.
 */
export function WeekMenu({ placement }: { placement: Placement }) {
  const [open, setOpen] = useState(false)
  const [settingOpen, setSettingOpen] = useState(false)
  const settingNext = useRef(false)
  return (
    <>
      <button
        type="button"
        aria-label={texts.more}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier text-bouton font-extrabold shadow-dur-petit"
      >
        …
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        afterClose={() => {
          setSettingOpen(settingNext.current)
          settingNext.current = false
        }}
        title={texts.more}
      >
        <div className="mt-3 flex flex-col gap-3">
          <Button
            variant="blanc"
            onClick={() => {
              settingNext.current = true
              setOpen(false)
            }}
          >
            {texts.placement.fillMealsSetting}
          </Button>
          <Button
            variant="blanc"
            disabled={placement.busy}
            onClick={() => {
              setOpen(false)
              placement.place(null)
            }}
          >
            {texts.placement.replaceRest}
          </Button>
        </div>
      </Sheet>
      <FillMealsSettingSheet open={settingOpen} onClose={() => setSettingOpen(false)} />
    </>
  )
}
