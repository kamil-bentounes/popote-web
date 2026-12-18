import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { fillMealsOptions, type FillMeals } from '../../api/ressources/placement'
import { etats } from '../../textes/etats'
import { week as texts } from '../../textes/week'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { useFillMealsSave } from './usePlacement'

/** Tant que la personne n'a pas répondu, le placement remplit ses soirs (§ 5.1) : c'est ce que la feuille coche d'office. */
const UNANSWERED: FillMeals = { lunch: false, dinner: true }

/**
 * « Je remplis quels repas ? » (§ 5.1), posée une fois, au premier « Oui, place-les » : « Les soirs » cochée d'office, « Les midis » à
 * côté. Sans aucun repas coché, il n'y aurait rien à placer : « C'est ça » ne se touche pas, et la feuille dit pourquoi.
 */
export function FillMealsSheet({
  open,
  busy,
  failed,
  onChoose,
  onClose,
  afterClose,
}: {
  open: boolean
  busy: boolean
  failed: boolean
  onChoose: (fillMeals: FillMeals) => void
  onClose: () => void
  /** La feuille fermée : « Oui, place-les », qui l'a ouverte, n'est plus là pour reprendre le focus. */
  afterClose: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} afterClose={afterClose} title={texts.placement.fillMeals.title}>
      <FillMealsForm initial={UNANSWERED} busy={busy} failed={failed} noneAllowed={false} onChoose={onChoose} />
    </Sheet>
  )
}

/**
 * « Les repas à remplir », dans « … » : le choix noté, relu à l'ouverture, à changer. Rien n'est proposé ensuite. Comme dans Réglages
 * › La cuisine, aucun repas est un choix : Popote ne remplit alors rien pour moi.
 */
export function FillMealsSettingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={texts.placement.fillMeals.title}>
      <FillMealsSetting onSaved={onClose} />
    </Sheet>
  )
}

function FillMealsSetting({ onSaved }: { onSaved: () => void }) {
  const noted = useQuery(fillMealsOptions)
  const save = useFillMealsSave()
  if (noted.isPending) return <p className="mt-3 text-note">{etats.chargement}</p>
  // Des cases cochées au hasard se liraient comme le choix noté : sans lui, la feuille ne montre rien à changer.
  if (noted.isError) {
    return (
      <div className="mt-3 flex flex-col gap-3">
        <p>{texts.placement.fillMeals.unread}</p>
        <Button variant="blanc" busy={noted.isFetching} onClick={() => void noted.refetch()}>
          {etats.reessayer}
        </Button>
      </div>
    )
  }
  return (
    <FillMealsForm
      initial={noted.data.fill_meals ?? UNANSWERED}
      busy={save.isPending}
      failed={save.isError}
      noneAllowed
      onChoose={(fillMeals) => save.mutate({ fillMeals, cle: nouvelleCle() }, { onSuccess: onSaved })}
    />
  )
}

function FillMealsForm({
  initial,
  busy,
  failed,
  noneAllowed,
  onChoose,
}: {
  initial: FillMeals
  busy: boolean
  failed: boolean
  noneAllowed: boolean
  onChoose: (fillMeals: FillMeals) => void
}) {
  const [dinner, setDinner] = useState(initial.dinner)
  const [lunch, setLunch] = useState(initial.lunch)
  const none = !lunch && !dinner
  const noneSaid = noneAllowed ? texts.placement.fillMeals.none : texts.placement.fillMeals.pickOne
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
          <input type="checkbox" className="size-7" checked={checked} onChange={(event) => change(event.target.checked)} />
          {name}
        </label>
      ))}
      <p className="text-note">{texts.placement.fillMeals.remember}</p>
      <output className="text-note">{failed ? texts.write.refused : none ? noneSaid : ''}</output>
      <Button type="submit" busy={busy} disabled={none && !noneAllowed}>
        {texts.placement.fillMeals.confirm}
      </Button>
    </form>
  )
}
