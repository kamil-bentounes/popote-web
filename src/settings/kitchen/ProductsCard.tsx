import { useId, useRef, useState } from 'react'
import type { EditableFood } from '../../api/ressources/foods'
import { settings } from '../../textes/settings'
import { Sheet } from '../../ui/Sheet'
import { isGram } from './product'
import { ProductEditor } from './ProductEditor'
import { useFoodWriter } from './useFoodWriter'

const textes = settings.kitchen.products

interface ProductsCardProps {
  foods: readonly EditableFood[]
  supplementId: string | null
  announce: (phrase: string) => void
}

/** Le titre de la carte, ou une ligne : où va le focus une fois la feuille fermée, quand la ligne qui l'a ouverte n'y est plus. */
type FocusTarget = { kind: 'title' } | { kind: 'row'; id: string }

/**
 * « Nos produits » (spec § 7) : ce que le foyer a appris à Popote, une ligne par produit (le nom, les valeurs pour 100 g, l'unité).
 * Toucher une ligne ouvre sa feuille, qui le corrige ou le retire.
 */
export function ProductsCard({ foods, supplementId, announce }: ProductsCardProps) {
  const headingId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const rows = useRef(new Map<string, HTMLButtonElement>())
  const writer = useFoodWriter()
  const [open, setOpen] = useState(false)
  // La feuille garde le produit ouvert pendant qu'elle redescend, même retiré de la liste.
  const [shown, setShown] = useState<EditableFood>()
  const focusTarget = useRef<FocusTarget>(undefined)
  const food = shown && (foods.find((one) => one.id === shown.id) ?? shown)

  const openSheet = (opened: EditableFood) => {
    // Une réponse arrivée après une fermeture par Échap a pu laisser sa cible : la prochaine fermeture ne la reprend pas.
    focusTarget.current = undefined
    writer.dismiss()
    setShown(opened)
    setOpen(true)
  }

  const close = (target: FocusTarget) => {
    focusTarget.current = target
    setOpen(false)
  }

  const afterClose = () => {
    const target = focusTarget.current
    focusTarget.current = undefined
    if (target === undefined) return
    const row = target.kind === 'row' ? rows.current.get(target.id) : undefined
    ;(row ?? title.current)?.focus()
  }

  const removedFrom = (removed: EditableFood): FocusTarget => {
    const index = foods.findIndex((one) => one.id === removed.id)
    const neighbour = foods[index + 1] ?? foods[index - 1]
    return neighbour === undefined ? { kind: 'title' } : { kind: 'row', id: neighbour.id }
  }

  return (
    <>
      <section aria-labelledby={headingId} className="bloc flex flex-col gap-1.5 px-3 pt-2.5 pb-3">
        <h2 ref={title} id={headingId} tabIndex={-1} className="titre text-titre-s">
          {textes.title}
        </h2>
        {foods.length === 0 ? (
          <p className="text-note text-gris">
            <strong className="text-texte">{textes.empty.strong}</strong> {textes.empty.after}
          </p>
        ) : (
          <ul aria-labelledby={headingId} className="flex flex-col">
            {foods.map((one) => (
              <li key={one.id}>
                <button
                  ref={(button) => {
                    if (button === null) rows.current.delete(one.id)
                    else rows.current.set(one.id, button)
                  }}
                  type="button"
                  className="flex min-h-11 w-full cursor-pointer flex-col items-start rounded-petit py-1.5 text-left focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-encre"
                  onClick={() => openSheet(one)}
                >
                  <strong className="break-words text-texte">{one.name}</strong>
                  <small className="text-note text-gris">{textes.values(one.per_100g.kcal, one.per_100g.protein_g)}</small>
                  <small className="text-note text-gris">{isGram(one.unit) ? textes.perGram : textes.perUnit(one.unit, one.unit_g)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Sheet open={open} onClose={() => setOpen(false)} afterClose={afterClose} title={food?.name ?? textes.title}>
        {food !== undefined && (
          <ProductEditor
            food={food}
            isSupplement={food.id === supplementId}
            writer={writer}
            outcome={{
              onCorrected: (corrected) => {
                close({ kind: 'row', id: corrected.id })
                announce(textes.corrected(corrected.name))
              },
              onGone: () => {
                close({ kind: 'title' })
                announce(textes.gone)
              },
            }}
            onRemoved={() => {
              close(removedFrom(food))
              announce(textes.removed(food.name))
            }}
            onClose={() => close({ kind: 'row', id: food.id })}
          />
        )}
      </Sheet>
    </>
  )
}
