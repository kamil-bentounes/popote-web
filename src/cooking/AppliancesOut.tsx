import { useEffect, useEffectEvent, useRef } from 'react'
import { StrongPhrase } from '../budget/StrongPhrase'
import type { ApplianceOut } from '../api/ressources/cooking-kitchen'
import { kitchen as texts } from '../textes/kitchen'
import { Button } from '../ui/Button'
import { focusLost } from '../ui/focus'

interface AppliancesOutProps {
  appliances: readonly ApplianceOut[]
  titleOf: (recipeId: string) => string
  busy: boolean
  onReturn: (appliance: string) => void
  onRemove: (recipeIds: readonly string[], titles: readonly string[]) => void
  /** Le bouton appuyé est parti avec ce qu'il réglait, et le focus avec lui. */
  onLeftWithoutFocus: () => void
}

/**
 * Un appareil pris (§ 11.4), sur chaque téléphone de la session : « **Sans le four**, « Poulet » attend. », puis les choix du § 10.1.
 * « Je rallume le four » le rend ; « Je l'enlève » retire du menu les recettes dont aucune étape n'est commencée, les autres attendent
 * son retour. Un appareil que rien n'attend ne se dit pas : « … » le rend.
 */
export function AppliancesOut({ appliances, titleOf, busy, onReturn, onRemove, onLeftWithoutFocus }: AppliancesOutProps) {
  const shown = appliances
    .filter(({ waiting_recipes }) => waiting_recipes.length > 0)
    .map(({ appliance, waiting_recipes }) => ({
      appliance,
      waiting_recipes,
      removable: waiting_recipes.filter((recipe) => recipe.removable).map(({ recipe_id }) => recipe_id),
    }))
  // Un appui qui réussit emporte son bouton (l'appareil rendu, la dernière recette enlevée) : sans relève, le focus tombait sur `body`.
  const pressed = useRef(false)
  const buttons = shown.map(({ appliance, removable }) => `${appliance}${removable.length > 0 ? '+' : ''}`).join(' ')
  const leftWithoutFocus = useEffectEvent(onLeftWithoutFocus)
  useEffect(() => {
    if (!pressed.current || !focusLost()) return
    pressed.current = false
    leftWithoutFocus()
  }, [buttons])

  const press = (gesture: () => void) => {
    pressed.current = true
    gesture()
  }

  return shown.map(({ appliance, waiting_recipes, removable }) => {
    const removableTitles = removable.map(titleOf)
    return (
      <section key={appliance} aria-label={texts.taken(appliance)} className="flex flex-col gap-3">
        <p>
          <StrongPhrase phrase={texts.applianceOut.waiting(appliance, waiting_recipes.map(({ recipe_id }) => titleOf(recipe_id)))} />
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="jaune" size="petit" busy={busy} onClick={() => press(() => onReturn(appliance))}>
            {texts.applianceOut.turnOn(appliance)}
          </Button>
          {removable.length > 0 && (
            <Button variant="blanc" size="petit" busy={busy} onClick={() => press(() => onRemove(removable, removableTitles))}>
              {texts.applianceOut.remove(removableTitles, removable.length === waiting_recipes.length)}
            </Button>
          )}
        </div>
      </section>
    )
  })
}
