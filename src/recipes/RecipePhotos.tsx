import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { PHOTOS_MAX, PHOTOS_MAX_BYTES } from '../api/ressources/recipe-drafts'
import { addRecipe } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'
import { LinkButton } from '../ui/LinkButton'
import { PhotoTooHeavy, PhotoUnreadable, shrinkPhoto } from '../ui/photo'

const texts = addRecipe.photo

type Refusal = 'tooMany' | 'unreadable' | 'tooHeavy' | 'tooHeavyTogether'

interface RecipePhotosProps {
  /** Les pages déjà réduites, dans l'ordre : elles survivent à la feuille, pour être redonnées après un échec. */
  photos: readonly Blob[]
  change: (photos: readonly Blob[]) => void
  read: (photos: readonly Blob[]) => void
}

const weight = (photos: readonly Blob[]) => photos.reduce((total, photo) => total + photo.size, 0)

/**
 * « Prendre en photo » (spec du monde Cuisiner, § 8.1 et § 8.6) : une à trois pages, réduites sur l'appareil dès qu'elles sont choisies,
 * pour que rien de ce que l'API refuserait ne parte. Les deux lignes d'avant l'envoi restent en tête de la feuille, et décrivent les
 * deux gestes qui mènent à l'envoi : choisir une photo, puis « Lire ». Pendant qu'une photo se prépare, la liste ne change pas sous
 * elle : « Retirer » et « Lire » attendent.
 */
export function RecipePhotos({ photos, change, read }: RecipePhotosProps) {
  const [preparing, setPreparing] = useState(false)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  // La feuille fermée démonte ce contenu : une photo qui finit de se préparer après ne remplace pas la liste d'une feuille rouverte.
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  const maskId = useId()
  const whereId = useId()
  const full = photos.length >= PHOTOS_MAX

  const pick = () => {
    if (preparing) return
    if (full) setRefusal('tooMany')
    else picker.current?.click()
  }

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])]
    // Rechoisir la même photo, après l'avoir retirée, doit encore prévenir.
    event.target.value = ''
    if (files.length === 0) return
    if (photos.length + files.length > PHOTOS_MAX) {
      setRefusal('tooMany')
      return
    }
    setRefusal(null)
    setPreparing(true)
    try {
      const chosen = [...photos]
      // Une à une : trois photos de 12 Mpx décodées ensemble pèseraient 150 Mo, de quoi faire fermer l'onglet d'un petit téléphone.
      for (const file of files) chosen.push(await shrinkPhoto(file))
      if (!shown.current) return
      if (weight(chosen) > PHOTOS_MAX_BYTES) setRefusal('tooHeavyTogether')
      else change(chosen)
    } catch (error) {
      if (error instanceof PhotoTooHeavy) setRefusal('tooHeavy')
      else if (error instanceof PhotoUnreadable) setRefusal('unreadable')
      else throw error
    } finally {
      setPreparing(false)
    }
  }

  const remove = (page: number) => {
    if (preparing) return
    setRefusal(null)
    change(photos.filter((_, index) => index !== page))
  }

  const send = () => {
    if (!preparing) read(photos)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="bulle flex flex-col gap-2 bg-jaune-pale">
        <p id={maskId}>
          <strong>{texts.mask.strong}</strong>
          {texts.mask.after}
        </p>
        <p id={whereId}>{texts.where}</p>
      </div>
      <p className="text-note">{texts.help}</p>
      {photos.length > 0 && (
        <ol className="flex flex-col gap-2">
          {photos.map((_, page) => (
            <li key={page} className="flex min-h-11 items-center justify-between gap-2">
              <span className="text-texte">{texts.page(page + 1)}</span>
              <LinkButton aria-disabled={preparing || undefined} onClick={() => remove(page)}>
                {texts.remove(page + 1)}
              </LinkButton>
            </li>
          ))}
        </ol>
      )}
      <output className="text-note">{preparing ? texts.preparing : null}</output>
      {refusal !== null && (
        <p role="alert" className="text-note text-erreur">
          {texts[refusal]}
        </p>
      )}
      <Button
        variant={photos.length === 0 ? 'principal' : 'blanc'}
        aria-describedby={maskId}
        aria-disabled={preparing || undefined}
        onClick={pick}
      >
        {texts.add}
      </Button>
      {/* Sans `capture` : une page se photographie, ou se choisit parmi les images (une capture d'écran) ; plusieurs d'un geste. */}
      <input
        ref={picker}
        type="file"
        aria-label={texts.add}
        accept="image/*"
        multiple
        hidden
        disabled={preparing}
        onChange={(event) => void choose(event)}
      />
      {photos.length > 0 && (
        <Button aria-describedby={`${maskId} ${whereId}`} aria-disabled={preparing || undefined} onClick={send}>
          {texts.read}
        </Button>
      )}
    </div>
  )
}
