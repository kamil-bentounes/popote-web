import { useCallback } from 'react'
import { recipeDraft } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'

const texts = recipeDraft.dishPhoto

/** La case, sous la photo qu'elle garderait. L'aperçu est lu de la mémoire (`blob:`), et libéré quand il quitte l'écran. */
export function DishPhotoChoice({ photo, chosen, onChoose }: { photo: Blob; chosen: boolean; onChoose: (chosen: boolean) => void }) {
  const preview = useCallback(
    (image: HTMLImageElement) => {
      const address = URL.createObjectURL(photo)
      image.src = address
      return () => URL.revokeObjectURL(address)
    },
    [photo],
  )
  return (
    <div className="flex items-center gap-3">
      <img ref={preview} alt={texts.picture} className="size-16 rounded-petit border-[length:var(--trait)] border-encre object-cover" />
      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-5 accent-encre" checked={chosen} onChange={(event) => onChoose(event.target.checked)} />
        {texts.keep}
      </label>
    </div>
  )
}

/** Après « Gardée » : la photo en route, ou son échec, qui ne défait pas la recette. */
export function DishPhotoStatus({ sending, retry }: { sending: boolean; retry: (() => void) | null }) {
  return (
    <>
      <output>{sending ? texts.sending : ''}</output>
      {retry !== null && (
        <>
          <p role="alert">
            <strong>{texts.failed.strong}</strong>
            {texts.failed.after}
          </p>
          <Button variant="blanc" onClick={retry}>
            {texts.again}
          </Button>
        </>
      )}
    </>
  )
}
