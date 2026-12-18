import { useEffect, useRef, useState } from 'react'
import type { Phrase } from '../../textes/budget'
import { budgetSettings } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { StrongPhrase } from '../StrongPhrase'
import { useEditing } from './useEditing'

const texts = budgetSettings.bank

/**
 * Un geste qui efface (« Débrancher », « Changer de banque »), puis sa confirmation (spec du monde Budget, § 11.2, § 11.4 et § 11.6) :
 * rien ne part avant le second bouton. La confirmation reste en place, son bouton occupé, tant que l'écriture court : refermée tout de
 * suite, elle ferait remonter la page, et un second toucher tomberait sur le bouton de la ligne suivante. Elle se referme à la fin de
 * l'écriture, et rend le focus au premier bouton s'il était encore en elle (la fin de l'écriture a pu le mener ailleurs) ; « Annuler »
 * le lui rend aussi.
 */
export function ConfirmedAction(props: { action: string; label?: string; confirm: Phrase; busy?: boolean; pause?: boolean; onConfirm: () => Promise<void> | void }) {
  const { action, label, confirm, busy = false, pause = false, onConfirm } = props
  const { editing, opener, open, close, dismiss } = useEditing()
  const confirmation = useRef<HTMLFieldSetElement>(null)
  const [sent, setSent] = useState(false)
  useEffect(() => {
    if (editing) confirmation.current?.focus()
  }, [editing])
  const confirmAndWait = async () => {
    setSent(true)
    await onConfirm()
    setSent(false)
    if (confirmation.current?.contains(document.activeElement)) close()
    else dismiss()
  }
  return (
    <>
      <Button ref={opener} variant="blanc" size="petit" className="self-start" aria-label={label} aria-expanded={editing} busy={busy} pause={pause} onClick={open}>
        {action}
      </Button>
      {editing && (
        <fieldset ref={confirmation} tabIndex={-1} className="flex flex-col gap-2.5 pt-1">
          <legend className="float-left mb-2.5">
            <StrongPhrase phrase={confirm} />
          </legend>
          <div className="flex gap-2">
            <Button
              variant="danger"
              size="petit"
              className="flex-1"
              busy={sent}
              onClick={() => void confirmAndWait()}
            >
              {action}
            </Button>
            <Button variant="blanc" size="petit" className="flex-1" pause={sent} onClick={close}>
              {texts.cancel}
            </Button>
          </div>
        </fieldset>
      )}
    </>
  )
}
