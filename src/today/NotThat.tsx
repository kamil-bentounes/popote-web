import { useMutation } from '@tanstack/react-query'
import { useId, useRef, useState, type FormEvent } from 'react'
import { estRefus } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { delaiDeReprise, reessaie } from '../api/reprises'
import { sendFeedback, type AnsweredTurn, type Asker, type FeedbackCause } from '../api/ressources/assistant'
import { Choices } from '../budget/setup/Choices'
import { phraseDErreur } from '../etats/phrase-erreur'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'

const words = texts.popote.notThat
const CAUSES = (Object.keys(words.causes) as FeedbackCause[]).map((cause) => ({ value: cause, text: words.causes[cause] }))
const KEEP: { value: 'no' | 'yes'; text: string }[] = [
  { value: 'no', text: words.no },
  { value: 'yes', text: words.yes },
]

/**
 * « Ce n'est pas ça » (plan IA, I14c), sous la dernière réponse : la personne dit ce qui ne va pas, et si sa phrase peut servir aux essais
 * de Popote. `onOpen` part à l'ouverture (le mode vocal y coupe le micro). Le merci se dit dans une région vivante : le geste reste, un
 * second retour sur le même tour remplace le premier.
 */
export function NotThat({ turn, asker = 'app', onOpen }: { turn: AnsweredTurn; asker?: Asker; onOpen?: () => void }) {
  const [open, setOpen] = useState(false)
  const [thanked, setThanked] = useState(false)
  return (
    <div className="mr-8 flex flex-wrap items-center gap-2 self-start">
      <Button
        size="petit"
        variant="blanc"
        onClick={() => {
          onOpen?.()
          setThanked(false)
          setOpen(true)
        }}
      >
        {words.open}
      </Button>
      <p aria-live="polite">{thanked ? words.thanks : ''}</p>
      <Sheet open={open} onClose={() => setOpen(false)} title={words.title}>
        <FeedbackForm
          turn={turn}
          asker={asker}
          onSent={() => {
            setThanked(true)
            setOpen(false)
          }}
        />
      </Sheet>
    </div>
  )
}

function FeedbackForm({ turn, asker, onSent }: { turn: AnsweredTurn; asker: Asker; onSent: () => void }) {
  const names = useId()
  const [cause, setCause] = useState<FeedbackCause | null>(null)
  const [keepPhrase, setKeepPhrase] = useState(false)
  const [missingCause, setMissingCause] = useState(false)
  // La clé d'un envoi qui n'est pas arrivé resservira au même envoi : l'API ne l'écrit qu'une fois.
  const sent = useRef<{ body: string; key: CleIdempotence } | null>(null)
  const feedback = useMutation({
    retry: reessaie,
    retryDelay: delaiDeReprise,
    mutationFn: ({ key, ...choice }: { cause: FeedbackCause; keepPhrase: boolean; key: CleIdempotence }) => sendFeedback(turn, choice, key, asker),
    onSuccess: onSent,
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (cause === null) {
      setMissingCause(true)
      return
    }
    const choice = { cause, keepPhrase }
    const body = JSON.stringify(choice)
    if (sent.current?.body !== body) sent.current = { body, key: nouvelleCle() }
    feedback.mutate({ ...choice, key: sent.current.key })
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <Choices
        legend={words.cause}
        name={`${names}-cause`}
        options={CAUSES}
        value={cause}
        onChange={(chosen) => {
          setCause(chosen)
          setMissingCause(false)
        }}
        error={missingCause ? words.chooseCause : undefined}
        wrap
      />
      <div className="flex flex-col gap-1">
        <Choices legend={words.keep} name={`${names}-keep`} options={KEEP} value={keepPhrase ? 'yes' : 'no'} onChange={(kept) => setKeepPhrase(kept === 'yes')} />
        <p className="text-note">{words.keepHelp}</p>
      </div>
      {feedback.isError && (
        <p role="alert">{estRefus(feedback.error, 404, 'reponse_introuvable') ? words.lost : phraseDErreur(feedback.error).phrase}</p>
      )}
      <Button type="submit" busy={feedback.isPending}>
        {words.send}
      </Button>
    </form>
  )
}
