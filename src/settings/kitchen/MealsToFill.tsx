import { useQueryClient } from '@tanstack/react-query'
import { useId, useRef } from 'react'
import { nouvelleCle } from '../../api/idempotence'
import { placementOptions, usePlacementWrite, type FillMeals } from '../../api/ressources/kitchen'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Coche } from '../../ui/icones'
import { Refusal, WriteStatus } from './WriteStatus'

const textes = settings.kitchen.meals
// Sans réponse de la personne, le placement remplit ses soirs (contrat de `/me/placement-settings`).
const UNANSWERED = { lunch: false, dinner: true }
const MEALS = ['dinner', 'lunch'] as const

/** « Les repas à remplir » : les soirs, les midis, ou ni l'un ni l'autre ; c'est le réglage de la personne, pas du foyer. */
export function MealsToFill({ fillMeals, announce }: { fillMeals: FillMeals; announce: (phrase: string) => void }) {
  const headingId = useId()
  const queryClient = useQueryClient()
  const write = usePlacementWrite()
  const attempt = useRef<AbortController>(undefined)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const current = fillMeals ?? UNANSWERED
  const touched = write.isPending ? MEALS.find((meal) => write.variables.fillMeals[meal] !== current[meal]) : undefined

  const toggle = (meal: (typeof MEALS)[number]) => {
    if (attempt.current !== undefined) return
    const controller = new AbortController()
    attempt.current = controller
    const wanted = { ...current, [meal]: !current[meal] }
    write.mutate(
      { fillMeals: wanted, cle: nouvelleCle(), signal: controller.signal },
      {
        onSuccess: ({ fill_meals: written }) => announce(textes.chosen(written ?? UNANSWERED)),
        onSettled: () => {
          if (attempt.current === controller) attempt.current = undefined
        },
      },
    )
  }

  const cancel = () => {
    attempt.current?.abort()
    attempt.current = undefined
    write.reset()
    void queryClient.invalidateQueries({ queryKey: placementOptions.queryKey })
    if (touched !== undefined) buttons.current.get(touched)?.focus()
  }

  return (
    <section aria-labelledby={headingId} className="bloc flex flex-col gap-2.5 px-3 pt-2.5 pb-3">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.title}
      </h2>
      <div className="flex flex-wrap gap-2">
        {MEALS.map((meal) => (
          <Button
            key={meal}
            ref={(button) => {
              if (button === null) buttons.current.delete(meal)
              else buttons.current.set(meal, button)
            }}
            variant={current[meal] ? 'jaune' : 'blanc'}
            size="petit"
            aria-pressed={current[meal]}
            busy={touched === meal}
            pause={write.isPending && touched !== meal}
            onClick={() => toggle(meal)}
          >
            {current[meal] && <Coche className="size-4" />}
            {textes[meal]}
          </Button>
        ))}
      </div>
      <WriteStatus pending={write.isPending} onCancel={cancel} />
      {write.isError && <Refusal error={write.error} />}
    </section>
  )
}
