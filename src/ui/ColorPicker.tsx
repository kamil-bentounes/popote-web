import { useEffect, useRef, type ReactNode } from 'react'
import { composants } from '../textes/composants'
import { classes } from './classes'
import { Coche } from './icones'
import { MEMBER_TONES, type MemberTone } from './memberTone'

// Écrits en entier : Tailwind ne voit pas une classe composée à l'exécution.
const BACKGROUND: Record<MemberTone, string> = { jaune: 'bg-jaune', menthe: 'bg-menthe', ciel: 'bg-ciel', rose: 'bg-rose', orange: 'bg-orange', lilas: 'bg-lilas' }

export interface ColorPickerProps {
  /** Ce que la couleur désigne (« La couleur de Sam ») : la légende du groupe. */
  legend: string
  /** Absente quand la place lue n'est pas l'une des six : aucune pastille n'est alors choisie. */
  chosen: MemberTone | undefined
  /** Les couleurs qu'un autre a prises, avec son prénom : deux membres n'ont jamais la même. */
  takenBy: Partial<Record<MemberTone, string>>
  /** La couleur demandée dont la réponse n'est pas arrivée. */
  pending?: MemberTone
  /** Ouvert par un toucher : le focus va à la couleur choisie. */
  focusChosen?: boolean
  /** Demande une couleur libre ; le sélecteur ne la montre choisie qu'avec la réponse de l'API, par `chosen`. */
  onChoose: (tone: MemberTone) => void
  /** Ce qui se dit sous les pastilles (l'échec d'une écriture). */
  children?: ReactNode
}

/**
 * Le sélecteur des six couleurs de membre (`.pastille-couleur`), ajouté au système par le monde « Foyer et réglages ». Une couleur prise
 * est grisée mais reste au clavier : son nom dit à qui elle est. La coche dit laquelle est choisie, pas seulement la couleur.
 */
export function ColorPicker({ legend, chosen, takenBy, pending, focusChosen = false, onChoose, children }: ColorPickerProps) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (focusChosen) current.current?.focus()
  }, [focusChosen])

  return (
    <fieldset className="bloc px-3 pt-2.5 pb-3">
      <legend className="titre float-left mb-2.5 w-full text-titre-s">{legend}</legend>
      <div className="clear-both flex flex-wrap justify-center gap-2.5">
        {MEMBER_TONES.map((tone) => {
          const holder = takenBy[tone]
          const name = composants.couleurs[tone]
          const isChosen = tone === chosen
          return (
            <button
              key={tone}
              ref={isChosen ? current : undefined}
              type="button"
              className={classes('pastille-couleur', BACKGROUND[tone])}
              aria-label={holder === undefined ? name : composants.couleurPrise(name, holder)}
              aria-pressed={isChosen}
              aria-disabled={holder === undefined ? undefined : true}
              aria-busy={tone === pending || undefined}
              onClick={() => {
                if (!isChosen && holder === undefined) onChoose(tone)
              }}
            >
              {isChosen && <Coche className="size-5" />}
            </button>
          )
        })}
      </div>
      {children}
    </fieldset>
  )
}
