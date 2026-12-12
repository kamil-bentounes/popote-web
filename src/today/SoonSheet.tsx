import type { ReactNode } from 'react'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'

/** La feuille « Bientôt » : ce qu'un bouton ouvrira n'existe pas encore. `children` dit quoi, quand une phrase le dit mieux que le titre. */
export function SoonSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children?: ReactNode }) {
  return (
    <Sheet open={open} onClose={onClose} title={texts.soon.title}>
      {children}
      <Button className="mt-4" onClick={onClose}>
        {texts.soon.close}
      </Button>
    </Sheet>
  )
}
