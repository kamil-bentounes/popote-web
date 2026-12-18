import { useEffect, useRef, useState, type FormEvent } from 'react'
import { estRefus } from '../../api/erreurs'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { useSaisieEnCours } from '../../pwa/saisie-en-cours'
import { composants } from '../../textes/composants'
import { settings } from '../../textes/settings'
import { Button } from '../../ui/Button'
import { Field } from '../../ui/Field'
import { LinkButton } from '../../ui/LinkButton'
import { householdName } from './name'
import type { RenameOutcome, useRename } from './useRename'

const textes = settings.ourHousehold

interface NameEditorProps {
  /** Le nom choisi, nul s'il n'y en a pas : le champ part de lui, et « Effacer le nom » n'existe qu'avec lui. */
  customName: string | null
  rename: ReturnType<typeof useRename>
  outcome: RenameOutcome
  onClose: () => void
}

/** Le champ du nom : la règle de l'API est vérifiée avant l'envoi ; le refus de l'API, s'il arrive quand même, se dit au même endroit. */
export function NameEditor({ customName, rename, outcome, onClose }: NameEditorProps) {
  const [draft, setDraft] = useState(customName ?? '')
  const [invalid, setInvalid] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useSaisieEnCours(draft !== (customName ?? ''))

  useEffect(() => input.current?.focus(), [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const name = householdName(draft)
    setInvalid(name === null)
    if (name === null) input.current?.focus()
    else rename.rename(name, outcome)
  }

  const cancel = () => {
    if (rename.pending !== undefined) rename.withdraw()
    onClose()
  }

  const { failure, pending } = rename
  const refusedByApi = estRefus(failure, 422, 'nom_de_foyer_invalide')
  // Le refus se lit sous le champ : le focus y revient, pour corriger sans chercher où.
  useEffect(() => {
    if (refusedByApi) input.current?.focus()
  }, [refusedByApi])
  const refused = invalid || refusedByApi
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2">
      <Field
        ref={input}
        label={textes.nameField}
        autoComplete="off"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        erreur={refused ? textes.invalidName : undefined}
      />
      {failure !== undefined && !refused && (
        <p role="alert" className="text-note text-erreur">
          {phraseDErreur(failure).phrase}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" busy={pending !== undefined && pending.customName !== null} pause={pending?.customName === null}>
          {textes.save}
        </Button>
        {customName !== null && (
          <Button variant="blanc" busy={pending?.customName === null} pause={pending !== undefined && pending.customName !== null} onClick={() => rename.rename(null, outcome)}>
            {textes.clear}
          </Button>
        )}
        <LinkButton onClick={cancel}>{composants.annuler}</LinkButton>
      </div>
    </form>
  )
}
