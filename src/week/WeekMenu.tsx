import { useRef, useState } from 'react'
import type { Week } from '../api/ressources/week'
import { week as texts } from '../textes/week'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { FillMealsSettingSheet } from './placement/FillMealsSheet'
import type { Placement } from './placement/usePlacement'

/** La feuille que « … » ouvre une fois redescendu : un dialogue à la fois. */
type Next = { kind: 'setting' } | { kind: 'catchUp'; personId: string }

/**
 * « … » (§ 5.1) : ce qui ne se demande pas tous les jours. « Les repas à remplir » ouvre sa feuille une fois celle-ci redescendue : un
 * dialogue à la fois, et le focus revient au bouton « … » à chaque fermeture. « Replace le reste » relance le placement sur les repas
 * encore vides ; il attend qu'une écriture du placement ait fini. « Rattraper pour Léa » ouvre les repas pas notés de l'autre (§ 5.3).
 */
export function WeekMenu({ week, placement, onCatchUp }: { week: Week | undefined; placement: Placement; onCatchUp: (personId: string) => void }) {
  const [open, setOpen] = useState(false)
  const [settingOpen, setSettingOpen] = useState(false)
  const next = useRef<Next | null>(null)
  useBackCloses('weekMenu', open, () => setOpen(false))
  const others = week?.people.filter((person) => person.person_id !== week.me) ?? []
  const openNext = (sheet: Next) => {
    next.current = sheet
    setOpen(false)
  }
  return (
    <>
      <button
        type="button"
        aria-label={texts.more}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier text-bouton font-extrabold shadow-dur-petit focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre focus-visible:shadow-[var(--shadow-dur-petit),0_0_0_11px_var(--color-jaune)]"
      >
        …
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        afterClose={() => {
          const sheet = next.current
          next.current = null
          if (sheet?.kind === 'setting') setSettingOpen(true)
          else if (sheet?.kind === 'catchUp') onCatchUp(sheet.personId)
        }}
        title={texts.more}
      >
        <div className="mt-3 flex flex-col gap-3">
          <Button variant="blanc" onClick={() => openNext({ kind: 'setting' })}>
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
          {others.map((person) => (
            <Button key={person.person_id} variant="blanc" onClick={() => openNext({ kind: 'catchUp', personId: person.person_id })}>
              {texts.catchUp.forOther(person.first_name)}
            </Button>
          ))}
        </div>
      </Sheet>
      <FillMealsSettingSheet open={settingOpen} onClose={() => setSettingOpen(false)} />
    </>
  )
}
