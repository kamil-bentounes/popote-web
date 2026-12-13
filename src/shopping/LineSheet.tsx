import { useState } from 'react'
import type { Aisle, ShoppingLine } from '../api/ressources/shopping'
import { shopping as texts } from '../textes/shopping'
import { SoonMark } from '../today/SoonMark'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'

const AISLES = Object.keys(texts.aisles) as Aisle[]

interface LineSheetProps {
  line: ShoppingLine
  /** Le rayon où la ligne est rangée : il n'est pas proposé. */
  aisle: Aisle
  open: boolean
  onClose: () => void
  /** La feuille est redescendue, le focus rendu au « … » : s'il n'existe plus, le parent le pose ailleurs. */
  afterClose: () => void
  onRemove: () => void
  onMove: (aisle: Aisle) => void
  onRecurring: (recurring: boolean) => void
}

/**
 * Le « … » d'une ligne (§ 9.3, § 9.4) : la retirer, la ranger dans un autre rayon, et pour un article ajouté à la main, le remettre à
 * chaque fois. « Pas trouvé » attend sa route dans l'API. Chaque geste referme la feuille : la ligne dit ensuite qu'il est en cours.
 */
export function LineSheet({ line, aisle, open, onClose, afterClose, onRemove, onMove, onRecurring }: LineSheetProps) {
  const [choosingAisle, setChoosingAisle] = useState(false)
  const then = (gesture: () => void) => () => {
    onClose()
    gesture()
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      afterClose={() => {
        setChoosingAisle(false)
        afterClose()
      }}
      title={choosingAisle ? texts.lineSheet.whichAisle : line.name}
    >
      {choosingAisle ? (
        <ul className="flex flex-col gap-2">
          {AISLES.filter((each) => each !== aisle).map((each, index) => (
            <li key={each}>
              {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- les rayons remplacent le bouton touché : le focus reste dans la feuille */}
              <Button variant="blanc" autoFocus={index === 0} onClick={then(() => onMove(each))}>
                {texts.aisles[each]}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col gap-3">
          <Button variant="danger" onClick={then(onRemove)}>
            {texts.lineSheet.remove}
          </Button>
          <Button variant="blanc" onClick={() => setChoosingAisle(true)}>
            {texts.lineSheet.move}
          </Button>
          {line.for.manual && (
            <Button variant="blanc" onClick={then(() => onRecurring(!line.recurring))}>
              {line.recurring ? texts.lineSheet.recurringOff : texts.lineSheet.recurringOn}
            </Button>
          )}
          <Button variant="blanc" disabled className="relative">
            {texts.lineSheet.notFound}
            <SoonMark />
          </Button>
          <Button variant="blanc" onClick={onClose}>
            {texts.lineSheet.close}
          </Button>
        </div>
      )}
    </Sheet>
  )
}
