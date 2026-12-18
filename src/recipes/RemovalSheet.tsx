import { useRef } from 'react'
import { phraseDErreur } from '../etats/phrase-erreur'
import { recipeSheet as texts } from '../textes/recipes'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'
import type { RemovalOutcome } from './useRecipeWrites'

interface RemovalSheetProps {
  open: boolean
  close: () => void
  outcome: RemovalOutcome | null
  busy: boolean
  remove: () => void
  /** Refusée parce que cuisinée ou du catalogue : « Plus jamais » la retire de la liste. */
  never: () => void
}

/**
 * Confirmer « Supprimer » : ça ne se défait pas. Refusé, la feuille dit pourquoi et propose ce qui reste possible (« Plus jamais »
 * pour une recette déjà cuisinée ; rien pour une recette au menu, qui se supprime une fois retirée) ; une panne laisse redemander.
 * Elle s'ouvre sur « Garder » : au clavier, deux fois Entrée ne suppriment rien.
 */
export function RemovalSheet({ open, close, outcome, busy, remove, never }: RemovalSheetProps) {
  const refused = outcome?.kind === 'cooked' || outcome?.kind === 'catalogue'
  const keepButton = useRef<HTMLButtonElement>(null)
  return (
    <Sheet open={open} onClose={close} title={texts.removal.title} initialFocus={keepButton}>
      <output className="block text-texte">
        {outcome === null
          ? texts.removal.warning
          : outcome.kind === 'failed'
            ? phraseDErreur(outcome.error).phrase
            : texts.removal[outcome.kind]}
      </output>
      <div className="mt-5 flex flex-col gap-3">
        {refused ? (
          <Button
            onClick={() => {
              never()
              close()
            }}
          >
            {texts.never}
          </Button>
        ) : (
          outcome?.kind !== 'stale' &&
          outcome?.kind !== 'onMenu' && (
            <Button variant="danger" busy={busy} onClick={remove}>
              {texts.removal.confirm}
            </Button>
          )
        )}
        <Button ref={keepButton} variant="blanc" onClick={close}>
          {outcome === null || outcome.kind === 'failed' ? texts.removal.keep : texts.removal.close}
        </Button>
      </div>
    </Sheet>
  )
}
