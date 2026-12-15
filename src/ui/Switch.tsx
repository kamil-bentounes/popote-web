import { useId, useRef, type ReactNode } from 'react'
import { composants } from '../textes/composants'

export interface SwitchProps {
  /** Ce que l'interrupteur règle (« Frigo ») : son nom, que le libellé posé à sa gauche porte. */
  label: string
  /** Une précision sous le libellé (« Le curry a froid. »), lue après l'état. */
  description?: ReactNode
  checked: boolean
  /**
   * L'écriture est partie, sans réponse encore : l'interrupteur garde son état, dit « En attente. » et offre « Annuler ». Il reste au
   * clavier (le focus ne saute pas) mais un nouvel appui ne demande rien : deux appuis ne font qu'une écriture.
   */
  pending?: boolean
  /** Le réglage n'est pas possible ici : l'interrupteur quitte l'ordre du clavier. */
  disabled?: boolean
  /** Demande l'état voulu ; l'interrupteur ne le prend qu'avec la réponse de l'API, par `checked`. */
  onToggle: (checked: boolean) => void
  /** Abandonne l'attente ; sans lui, l'écriture ne s'annule pas en route et « Annuler » n'est pas offert. */
  onCancel?: () => void
  /** Un bouton posé entre le libellé et l'interrupteur (« Écouter »). */
  action?: ReactNode
}

/**
 * L'interrupteur, ajouté au système par le monde « Foyer et réglages » (`.reglage`, `.interrupteur`) : une ligne, le libellé et sa
 * précision à gauche, le bouton `role="switch"` à droite. Un bouton plutôt qu'une case à cocher : son état ne change pas sous le doigt,
 * il attend la réponse (spec § 15).
 */
export function Switch({ label, description, checked, pending = false, disabled = false, onToggle, onCancel, action }: SwitchProps) {
  const id = useId()
  const control = useRef<HTMLButtonElement>(null)
  if (label.trim() === '') throw new RangeError('Switch : `label` est vide')
  const waiting = pending && !disabled
  const labelId = `${id}-libelle`
  const descriptionId = `${id}-description`
  const statusId = `${id}-statut`
  const describedBy = [description !== undefined && descriptionId, waiting && statusId].filter(Boolean).join(' ')
  const cancel = () => {
    onCancel?.()
    // « Annuler » disparaît avec l'attente : le focus revient à ce qui a été réglé, jamais au début de la page.
    control.current?.focus()
  }
  return (
    <div className="reglage">
      <div>
        {/* Toucher le libellé bascule l'interrupteur (`htmlFor`) ; `aria-labelledby` en fait le nom sans compter sur l'association implicite. */}
        <label id={labelId} htmlFor={id}>
          {label}
        </label>
        {description !== undefined && <small id={descriptionId}>{description}</small>}
        <span className="reglage-attente">
          <output id={statusId}>{waiting ? composants.enAttente : ''}</output>
          {waiting && onCancel !== undefined && (
            <button type="button" className="lien" onClick={cancel}>
              {composants.annuler}
            </button>
          )}
        </span>
      </div>
      {action}
      <button
        ref={control}
        id={id}
        type="button"
        role="switch"
        className="interrupteur"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={describedBy === '' ? undefined : describedBy}
        aria-disabled={waiting || undefined}
        disabled={disabled}
        // Le second clic d'un double appui (`detail` 2 et plus) n'est pas une autre demande : la réponse à la première a pu arriver
        // entre les deux, et il remettrait l'état d'avant. Au clavier, `detail` vaut 0 : chaque appui compte.
        onClick={(event) => {
          if (!waiting && event.detail <= 1) onToggle(!checked)
        }}
      />
    </div>
  )
}
