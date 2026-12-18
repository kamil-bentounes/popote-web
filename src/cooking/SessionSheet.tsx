import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { sessionOptions, type OpenSession } from '../api/ressources/cooking'
import { phraseDErreur } from '../etats/phrase-erreur'
import { cooking as texts } from '../textes/cooking'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { useBackCloses } from '../ui/useBackCloses'
import { useCancellation, useDayChange } from './useSessionWrites'

type View = 'actions' | 'cancel' | 'day'

interface SessionSheetProps {
  session: OpenSession
  /** Le nom de sa carte, qui titre la feuille. */
  name: string
  open: boolean
  close: () => void
  /** La feuille s'est refermée sur une session annulée : sa carte et son « … » n'existent plus, le focus va ailleurs. */
  afterCancel: () => void
}

/**
 * Le « … » d'une carte, avant la cuisine (§ 5) : « C'est pour quand ? » et « Annuler la session », avec sa confirmation. Chaque vue
 * pose le focus sur son premier geste : le bouton touché vient de disparaître.
 */
export function SessionSheet({ session, name, open, close, afterCancel }: SessionSheetProps) {
  useBackCloses('session', open, close)
  const [view, setView] = useState<View>('actions')
  const [cancelled, setCancelled] = useState(false)
  const reset = () => setView('actions')
  const title = view === 'cancel' ? texts.cancellation.title : view === 'day' ? texts.actions.when : name

  return (
    <Sheet
      open={open}
      onClose={close}
      afterClose={() => {
        reset()
        if (cancelled) afterCancel()
      }}
      title={title}
    >
      {view === 'actions' && (
        <div className="flex flex-col gap-3">
          <Button variant="blanc" onClick={() => setView('day')}>
            {texts.actions.when}
          </Button>
          <Button variant="danger" onClick={() => setView('cancel')}>
            {texts.actions.cancel}
          </Button>
          <Button variant="blanc" onClick={close}>
            {texts.actions.close}
          </Button>
        </div>
      )}
      {view === 'cancel' && (
        <Cancellation
          id={session.id}
          keep={close}
          cancelled={() => {
            setCancelled(true)
            close()
          }}
        />
      )}
      {view === 'day' && <DayForm id={session.id} done={close} />}
    </Sheet>
  )
}

function Cancellation({ id, keep, cancelled }: { id: string; keep: () => void; cancelled: () => void }) {
  const { cancel, busy, outcome } = useCancellation(id, cancelled)
  return (
    <>
      <output className="block text-texte">
        {outcome === null
          ? texts.cancellation.warning
          : outcome.kind === 'too_late'
            ? texts.cancellation.tooLate
            : phraseDErreur(outcome.error).phrase}
      </output>
      <div className="mt-5 flex flex-col gap-3">
        {outcome?.kind !== 'too_late' && (
          <Button variant="danger" busy={busy} onClick={cancel}>
            {texts.cancellation.confirm}
          </Button>
        )}
        <Button
          variant="blanc"
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- la confirmation remplace le bouton touché : le focus reste dans la feuille
          autoFocus
          onClick={keep}
        >
          {outcome?.kind === 'too_late' ? texts.actions.close : texts.cancellation.keep}
        </Button>
      </div>
    </>
  )
}

/** Le jour se choisit à la version lue de la session : elle se lit à l'ouverture, et se relit après un `412`. */
function DayForm({ id, done }: { id: string; done: () => void }) {
  const session = useQuery(sessionOptions(id))
  const { change, busy, outcome } = useDayChange(id, done)
  const [typed, setTyped] = useState<string | null>(null)
  // Après un `412`, le champ montre le jour relu, celui qui est posé : ce qui avait été tapé est oublié.
  const [seen, setSeen] = useState(outcome)
  if (seen !== outcome) {
    setSeen(outcome)
    if (outcome?.kind === 'stale') setTyped(null)
  }
  const read = session.data
  const day = typed ?? read?.day ?? ''

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (read === undefined || day === '') return
    change(day, read.version)
  }

  const said =
    outcome === null
      ? session.isError && read === undefined
        ? phraseDErreur(session.error).phrase
        : null
      : outcome.kind === 'failed'
        ? phraseDErreur(outcome.error).phrase
        : texts.day[outcome.kind === 'too_late' ? 'tooLate' : outcome.kind]

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field
        type="date"
        label={texts.day.label}
        autoComplete="off"
        // oxlint-disable-next-line jsx-a11y/no-autofocus -- le champ remplace le bouton touché : le focus reste dans la feuille
        autoFocus
        value={day}
        onChange={(event) => setTyped(event.target.value)}
      />
      <output className="block text-texte empty:hidden">{said}</output>
      {outcome?.kind !== 'too_late' && (
        <>
          <Button type="submit" busy={busy} disabled={read === undefined || day === ''}>
            {texts.day.save}
          </Button>
          {read !== undefined && read.day !== null && (
            <Button variant="blanc" busy={busy} onClick={() => change(null, read.version)}>
              {texts.day.clear}
            </Button>
          )}
        </>
      )}
      <Button variant="blanc" onClick={done}>
        {texts.actions.close}
      </Button>
    </form>
  )
}
