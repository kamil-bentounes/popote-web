import { useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { foodsOptions, kitchenOptions, placementOptions } from '../../api/ressources/kitchen'
import { useAnnonce } from '../../etats/useAnnonce'
import { settings } from '../../textes/settings'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { RememberedSummary } from '../remembered/RememberedSummary'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { Appliances } from './Appliances'
import { MealsToFill } from './MealsToFill'
import { SupplementCard } from './SupplementCard'
import { useKitchenWriter } from './useKitchenWriter'

/**
 * « La cuisine » (spec § 7) : les appareils et le complément du foyer, que les deux voient et changent, et les repas que la personne
 * remplit. Chaque réglage ne change qu'à la réponse de l'API, qui est annoncée.
 */
export function KitchenScreen() {
  const { data: kitchen } = useSuspenseQuery(kitchenOptions)
  const { data: placement } = useSuspenseQuery(placementOptions)
  const { data: foods } = useSuspenseQuery(foodsOptions)
  const writer = useKitchenWriter(kitchen.version)
  const [spoken, setSpoken] = useState('')
  const announcement = useAnnonce(spoken)

  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{settings.cards.kitchen}</h1>
      <Pot etat="repos" className="size-21 shrink-0" />
      <Appliances appliances={kitchen.appliances} writer={writer} announce={setSpoken} />
      <SupplementCard supplement={kitchen.supplement} foods={foods} writer={writer} announce={setSpoken} />
      <MealsToFill fillMeals={placement.fill_meals} announce={setSpoken} />
      <RememberedSummary />
      <output className="sr-seul">{announcement}</output>
    </Screen>
  )
}
