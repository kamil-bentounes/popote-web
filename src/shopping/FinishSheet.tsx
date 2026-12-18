import type { CompletionMode, ShoppingLine } from '../api/ressources/shopping'
import { shopping as texts } from '../textes/shopping'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'

interface FinishSheetProps {
  /** Ce qui reste à prendre pour les sessions : au moins une ligne. */
  left: ShoppingLine[]
  open: boolean
  onClose: () => void
  afterClose: () => void
  onChoose: (mode: CompletionMode) => void
}

/** « Il en reste 3. On en fait quoi ? » (§ 9.5) : les articles qui restent sont déjà là, attendront, ou quittent la liste. */
export function FinishSheet({ left, open, onClose, afterClose, onChoose }: FinishSheetProps) {
  useBackCloses('finishShopping', open, onClose)
  const choose = (mode: CompletionMode) => () => {
    onClose()
    onChoose(mode)
  }
  return (
    <Sheet open={open} onClose={onClose} afterClose={afterClose} title={texts.finish.title(left.map((line) => line.name))}>
      <p className="text-texte">{texts.finish.question}</p>
      <div className="mt-5 flex flex-col gap-3">
        <Button onClick={choose('have_them')}>{texts.finish.haveThem(left.length)}</Button>
        <Button variant="blanc" onClick={choose('keep_them')}>
          {texts.finish.keepThem}
        </Button>
        <Button variant="danger" onClick={choose('remove')}>
          {texts.finish.remove(left.length)}
        </Button>
      </div>
    </Sheet>
  )
}
