import { useState, type FormEvent } from 'react'
import { WISH_MAX } from '../api/ressources/recipe-drafts'
import { invention, type AdjustWords } from '../textes/recipe-drafts'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { cleanSaying, sayingRefusal } from './useInvention'

interface DraftAdjustProps {
  words: AdjustWords
  busy: boolean
  phrase: string
  onPhrase: (phrase: string) => void
  onAdjust: (phrase: string) => void
  /** « Autre idée », quand l'écran connaît la demande qui a inventé la recette. */
  onAnother: (() => void) | null
}

/**
 * Réécrire une recette en une phrase : ajuster une recette inventée (« Sans crème », spec § 8.5), ou en demander une autre ; dire ce
 * qui ne va pas dans une recette lue ou écrite (« Tu as coupé l'étape 3 en deux », § 8.4). La phrase reste dans son champ jusqu'à la
 * réécriture faite : après un échec, elle est là pour être redonnée.
 */
export function DraftAdjust({ words, busy, phrase, onPhrase, onAdjust, onAnother }: DraftAdjustProps) {
  const [error, setError] = useState<string>()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const cleaned = cleanSaying(phrase)
    const refusal = sayingRefusal(cleaned, words.refused)
    if (refusal === null) onAdjust(cleaned)
    else setError(refusal)
  }

  return (
    <form noValidate onSubmit={submit} className="bloc flex flex-col gap-4 p-5">
      <Field
        label={words.label}
        autoComplete="off"
        enterKeyHint="send"
        // Une marge au-delà de la borne : une phrase trop longue se dit, plutôt que d'être coupée sans un mot au collage.
        maxLength={WISH_MAX * 2}
        aide={words.help}
        erreur={error}
        value={phrase}
        onChange={(event) => {
          onPhrase(event.target.value)
          setError(undefined)
        }}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" busy={busy}>
          {words.send}
        </Button>
        {onAnother !== null && (
          <Button variant="blanc" busy={busy} onClick={onAnother}>
            {invention.another}
          </Button>
        )}
      </div>
    </form>
  )
}
