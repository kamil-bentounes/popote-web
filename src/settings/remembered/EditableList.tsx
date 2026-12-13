import { useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { settings } from '../../textes/settings'
import { Sheet } from '../../ui/Sheet'

const textes = settings.remembered.aboutYou

interface EditableListProps<Item extends { id: string }> {
  title: string
  items: readonly Item[]
  /** Là où va le focus quand la liste n'a plus de ligne à lui donner. */
  fallback: RefObject<HTMLElement | null>
  row: (item: Item) => ReactNode
  sheetTitle: (item: Item) => string
  /** `close(removed)` : la ligne reste (le focus y revient), ou elle s'en va (le focus passe à la suivante, ou à `fallback`). */
  editor: (item: Item, close: (removed: boolean) => void) => ReactNode
  onOpen: () => void
}

/**
 * Une liste de « De toi » (spec § 7) : toucher une ligne ouvre sa feuille, qui la corrige ou l'oublie. La feuille reste montée quand la
 * dernière ligne s'en va, le temps de redescendre et de rendre le focus.
 */
export function EditableList<Item extends { id: string }>({ title, items, fallback, row, sheetTitle, editor, onOpen }: EditableListProps<Item>) {
  const headingId = useId()
  const rows = useRef(new Map<string, HTMLButtonElement>())
  const [open, setOpen] = useState(false)
  // La feuille garde la ligne ouverte pendant qu'elle redescend, même oubliée.
  const [shown, setShown] = useState<Item>()
  // La ligne qui reprend le focus quand la feuille est redescendue ; `null` : aucune, le focus va à `fallback`.
  const [focusTarget, setFocusTarget] = useState<string | null>(null)
  const item = shown && (items.find((one) => one.id === shown.id) ?? shown)

  const openSheet = (opened: Item) => {
    onOpen()
    setFocusTarget(opened.id)
    setShown(opened)
    setOpen(true)
  }

  // `items` est la liste d'avant l'écriture : la voisine se cherche là, puis se retrouve (ou non) parmi les lignes à jour.
  const close = (closed: Item, removed: boolean) => {
    const index = items.findIndex((one) => one.id === closed.id)
    setFocusTarget(removed ? ((items[index + 1] ?? items[index - 1])?.id ?? null) : closed.id)
    setOpen(false)
  }

  const afterClose = () => {
    ;((focusTarget === null ? undefined : rows.current.get(focusTarget)) ?? fallback.current)?.focus()
  }

  return (
    <>
      {items.length > 0 && (
        <div className="bloc flex flex-col gap-1 px-3 pt-2.5 pb-3">
          <h3 id={headingId} className="titre text-titre-s">
            {title}
          </h3>
          <ul aria-labelledby={headingId} className="flex flex-col">
            {items.map((one) => (
              <li key={one.id}>
                <button
                  ref={(button) => {
                    if (button === null) rows.current.delete(one.id)
                    else rows.current.set(one.id, button)
                  }}
                  type="button"
                  className="flex min-h-11 w-full cursor-pointer flex-col items-start rounded-petit py-1.5 text-left break-words focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-encre"
                  onClick={() => openSheet(one)}
                >
                  {row(one)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} afterClose={afterClose} title={item === undefined ? textes.title : sheetTitle(item)}>
        {item !== undefined && editor(item, (removed) => close(item, removed))}
      </Sheet>
    </>
  )
}
