import { useEffect, useRef } from 'react'
import type { Phrase } from '../../textes/budget'
import { budgetSettings } from '../../textes/budget-settings'
import { Button } from '../../ui/Button'
import { StrongPhrase } from '../StrongPhrase'
import { useEditing } from './useEditing'

const texts = budgetSettings.bank

/**
 * « Débrancher », puis sa confirmation (spec du monde Budget, § 11.4 et § 11.6) : rien ne part avant le second « Débrancher ».
 * La confirmation se referme dès lors, le focus sur le premier bouton, occupé tant que l'écriture court ; « Annuler » le lui rend aussi.
 */
export function Disconnect(props: { label?: string; confirm: Phrase; busy: boolean; pause?: boolean; onConfirm: () => void }) {
  const { label, confirm, busy, pause = false, onConfirm } = props
  const { editing, opener, open, close } = useEditing()
  const confirmation = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    if (editing) confirmation.current?.focus()
  }, [editing])
  return (
    <>
      <Button ref={opener} variant="blanc" size="petit" className="self-start" aria-label={label} aria-expanded={editing} busy={busy} pause={pause} onClick={open}>
        {texts.disconnect}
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
              onClick={() => {
                close()
                onConfirm()
              }}
            >
              {texts.disconnect}
            </Button>
            <Button variant="blanc" size="petit" className="flex-1" onClick={close}>
              {texts.cancel}
            </Button>
          </div>
        </fieldset>
      )}
    </>
  )
}
