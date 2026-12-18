import { useState, type FormEvent } from 'react'
import { cooking } from '../textes/cooking'
import { TalkBar } from '../today/TalkBar'
import { useHidesTalkBar } from '../today/talk-bar-visibility'
import { usePopoteResting } from '../today/usePopoteView'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { HoldMicrophone } from './HoldMicrophone'
import { useHoldToTalk, type Heard } from './useHoldToTalk'
import { PHRASE_MAX } from './useProposedMenu'

const texts = cooking.proposal.say

interface MenuTalkBarProps {
  say: (phrase: string) => void
  heard: (heard: Heard) => void
}

/**
 * La barre « Parle-moi, ou écris » du menu proposé (spec du monde Cuisiner, § 6.2, « Le dire »), à la place de celle de la coque, et
 * de la colonne de Popote sur PC : la barre ouvre la feuille où écrire sa phrase, le micro maintenu l'écoute. Sans reconnaissance de
 * la parole sur l'appareil, elle n'a pas de micro. Popote au repos ne lirait pas la phrase : la barre redevient celle de la coque,
 * qui ouvre « Je me repose » et éteint son micro.
 */
export function MenuTalkBar({ say, heard }: MenuTalkBarProps) {
  useHidesTalkBar()
  const [open, setOpen] = useState(false)
  useBackCloses('menuTalk', open, () => setOpen(false))
  // Chaque ouverture repart d'une phrase vide.
  const [opening, setOpening] = useState(0)
  const hold = useHoldToTalk(heard)
  const resting = usePopoteResting()
  const microphone = hold.supported ? <HoldMicrophone listening={hold.listening} press={hold.press} release={hold.release} /> : null
  return (
    <>
      <TalkBar alwaysBar prompt={resting ? undefined : () => setOpen(true)} microphone={resting ? undefined : microphone} />
      <Sheet open={open} onClose={() => setOpen(false)} afterClose={() => setOpening((count) => count + 1)} title={texts.title}>
        <SayForm
          key={opening}
          onSay={(phrase) => {
            setOpen(false)
            say(phrase)
          }}
        />
      </Sheet>
    </>
  )
}

function SayForm({ onSay }: { onSay: (phrase: string) => void }) {
  const [phrase, setPhrase] = useState('')
  const [error, setError] = useState<string>()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const said = phrase.trim()
    if (said === '') return setError(texts.empty)
    onSay(said)
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <Field
        label={texts.phrase}
        autoComplete="off"
        maxLength={PHRASE_MAX}
        placeholder={texts.example}
        value={phrase}
        erreur={error}
        onChange={(event) => setPhrase(event.target.value)}
      />
      <Button type="submit">{texts.send}</Button>
    </form>
  )
}
