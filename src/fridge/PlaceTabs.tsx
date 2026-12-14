import type { KeyboardEvent } from 'react'
import { fridge as texts, type Place } from '../textes/fridge'
import { Flocon, Frigo, Placard } from '../ui/icones'

export const PLACES = ['fridge', 'freezer', 'pantry'] as const satisfies readonly Place[]
const ICONS = { fridge: Frigo, freezer: Flocon, pantry: Placard }

export const tabId = (place: Place) => `place-tab-${place}`
export const panelId = (place: Place) => `place-panel-${place}`

/** Les flèches passent à l'onglet d'à côté, en boucle ; Début et Fin, au premier et au dernier (motif d'onglets WAI-ARIA). */
const STEPS: Partial<Record<string, (index: number) => number>> = {
  ArrowRight: (index) => index + 1,
  ArrowLeft: (index) => index - 1,
  Home: () => 0,
  End: () => PLACES.length - 1,
}

/**
 * Les trois coins du frigo (§ 8), en onglets : un seul dans l'ordre du clavier, celui qui est choisi ; une flèche choisit l'onglet
 * qu'elle atteint (le contenu est déjà là, rien ne se charge). Sous 20rem de large (un téléphone de 320 px), les dessins
 * s'effacent : sans eux, les trois noms tiennent entiers.
 */
export function PlaceTabs({ selected, onSelect }: { selected: Place; onSelect: (place: Place) => void }) {
  const move = (event: KeyboardEvent) => {
    const step = STEPS[event.key]
    if (step === undefined) return
    event.preventDefault()
    const count = PLACES.length
    const place = PLACES[(step(PLACES.indexOf(selected)) + count) % count] ?? selected
    onSelect(place)
    document.getElementById(tabId(place))?.focus()
  }

  return (
    <div role="tablist" aria-label={texts.places} className="@container flex overflow-hidden rounded-champ border-[length:var(--trait)] border-encre bg-papier shadow-dur-petit">
      {PLACES.map((place) => {
        const isSelected = place === selected
        return (
          <button
            key={place}
            type="button"
            role="tab"
            id={tabId(place)}
            aria-selected={isSelected}
            aria-controls={panelId(place)}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onSelect(place)}
            onKeyDown={move}
            className="flex h-11.5 min-w-0 flex-auto items-center justify-center gap-1.5 px-2 font-titre @max-[20rem]:[&>svg]:hidden text-effet whitespace-nowrap text-encre focus-visible:outline-4 focus-visible:-outline-offset-4 focus-visible:outline-encre aria-selected:bg-jaune [&+&]:border-l-[length:var(--trait-fin)] [&+&]:border-encre"
          >
            <PlaceName place={place} />
          </button>
        )
      })}
    </div>
  )
}

/** Le nom d'un coin et son dessin : celui de son onglet, ou du titre de sa colonne sur PC. */
export function PlaceName({ place }: { place: Place }) {
  const Icon = ICONS[place]
  return (
    <>
      <Icon className="size-4.5" />
      {texts.place[place]}
    </>
  )
}
