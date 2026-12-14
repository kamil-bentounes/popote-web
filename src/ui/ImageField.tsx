import { useEffect, useRef, type ChangeEvent } from 'react'
import { Button } from './Button'

export interface ImageFieldProps {
  /** « Joindre une capture » : le bouton qui ouvre le choix. */
  chooseLabel: string
  removeLabel: string
  /** Le nom de l'aperçu, pour un lecteur d'écran. */
  previewLabel: string
  /** Les types proposés au choix (`image/jpeg,image/png`) ; l'écran vérifie lui-même le contenu de ce qui est choisi. */
  accept: string
  /** L'image retenue par l'écran, montrée ; `null` tant qu'il n'y en a pas. */
  file: File | null
  onChoose: (files: File[]) => void
  onRemove: () => void
}

// Le double de la hauteur montrée (`max-h-48`) : net sur un écran dense, sans garder en mémoire une capture entière.
const PREVIEW_HEIGHT = 384

/**
 * L'image choisie, dessinée et non posée par une adresse : rien de ce que la personne choisit ne devient un attribut de la page. L'image
 * décodée est rendue au navigateur dès qu'elle est dessinée, ou abandonnée si une autre l'a remplacée entre-temps.
 */
function ImagePreview({ file, label }: { file: File; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const replaced = new AbortController()
    createImageBitmap(file).then(
      (bitmap) => {
        const target = canvas.current
        if (!replaced.signal.aborted && target !== null) {
          const scale = Math.min(1, PREVIEW_HEIGHT / bitmap.height)
          target.width = Math.round(bitmap.width * scale)
          target.height = Math.round(bitmap.height * scale)
          target.getContext('2d')?.drawImage(bitmap, 0, 0, target.width, target.height)
        }
        bitmap.close()
      },
      // Un contenu que le navigateur ne sait pas décoder : l'aperçu reste vide, l'envoi dira ce que l'API en pense.
      () => undefined,
    )
    return () => replaced.abort()
  }, [file])
  return (
    <canvas
      ref={canvas}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- un `<img>` voudrait une adresse tirée du fichier choisi : l'aperçu est dessiné
      role="img"
      aria-label={label}
      className="h-auto max-h-48 w-auto max-w-full rounded-[10px] border-[length:var(--trait)] border-encre"
    />
  )
}

/**
 * Le champ d'une image, ajouté au système par le monde « Foyer et réglages » : un bouton ouvre le choix, l'image retenue est montrée
 * avec de quoi la retirer. Le bouton qui a servi disparaît : le focus passe à celui qui le remplace, s'il était dans le champ.
 */
export function ImageField({ chooseLabel, removeLabel, previewLabel, accept, file, onChoose, onRemove }: ImageFieldProps) {
  const field = useRef<HTMLSpanElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const shown = useRef(file)
  useEffect(() => {
    if (shown.current === file) return
    shown.current = file
    const focused = document.activeElement
    if (focused === document.body || field.current?.contains(focused)) field.current?.querySelector('button')?.focus()
  }, [file])

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    onChoose([...(event.target.files ?? [])])
    // Vidé : une image refusée puis choisie de nouveau redonne un changement.
    event.target.value = ''
  }

  return (
    <span ref={field} className="flex flex-col items-start gap-2">
      {file === null ? (
        <>
          <Button variant="blanc" size="petit" onClick={() => input.current?.click()}>
            {chooseLabel}
          </Button>
          {/* Ni `capture` ni `multiple` : une image que la personne choisit, jamais prise d'office. */}
          <input ref={input} type="file" accept={accept} aria-label={chooseLabel} hidden onChange={choose} />
        </>
      ) : (
        <>
          <ImagePreview file={file} label={previewLabel} />
          <Button variant="blanc" size="petit" onClick={onRemove}>
            {removeLabel}
          </Button>
        </>
      )}
    </span>
  )
}
