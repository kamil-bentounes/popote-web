import { useSuspenseQuery } from '@tanstack/react-query'
import { useId, useRef, useState, type FormEvent } from 'react'
import { estRefus } from '../../api/erreurs'
import { nouvelleCle } from '../../api/idempotence'
import { bugReportImageUrl, bugReportOptions, useAddWord, type AddWordVariables, type BugReport } from '../../api/ressources/bug-reports'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { compte } from '../../textes/compte'
import { help } from '../../textes/help'
import { Button } from '../../ui/Button'
import { Screen } from '../../ui/Screen'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { characters } from './characters'
import { statePhrase } from './report-state'
import { isScreen, screenName } from './screens'
import { Ticket, TicketRow } from './Ticket'

const WORD_MAX = 1000

/** Réparé et fermé sont définitifs : plus aucun mot ne s'ajoute. */
const isFinal = ({ state }: Pick<BugReport, 'state'>) => state === 'fixed' || state === 'closed'

/** Ce qu'un ajout en échec dit : les deux refus de l'API ont leur phrase, le reste celle de son état commun. */
function refusal(error: Error) {
  if (estRefus(error, 409, 'signalement_clos')) return { title: help.detail.refused.closed, text: null }
  if (estRefus(error, 409, 'trop_de_mots')) return { title: help.detail.refused.tooManyWords, text: null }
  const { phrase, aide } = phraseDErreur(error)
  return { title: phrase, text: aide }
}

/** L'image jointe, tant que l'API la garde ; une image qui ne se charge pas est au moins dite. */
function AttachedImage({ reportId }: { reportId: string }) {
  const [broken, setBroken] = useState(false)
  if (broken) return help.detail.imageAttached
  return (
    <img
      src={bugReportImageUrl(reportId)}
      alt={help.detail.imageAlt}
      decoding="async"
      onError={() => setBroken(true)}
      className="h-auto max-h-48 w-auto max-w-full rounded-[10px] border-[length:var(--trait)] border-encre"
    />
  )
}

/**
 * Un signalement de « Mes signalements » (spec § 10.2) : ce qui a été envoyé, tel que l'API l'a gardé (le texte, l'écran, l'appareil, la
 * version, les numéros d'erreurs, l'image), puis les mots, en texte, jamais interprétés. Tant qu'il n'est ni réparé ni fermé,
 * « Ajouter un mot » : le mot porte son identifiant et sa clé dès l'appui, et un nouvel appui avec le même texte rejoue le même, sans
 * doublon.
 */
export function ReportDetailScreen({ id }: { id: string }) {
  const { data: report } = useSuspenseQuery(bugReportOptions(id))
  const adding = useAddWord(id)
  const [text, setText] = useState('')
  const [textError, setTextError] = useState<'wordEmpty' | 'wordTooLong' | null>(null)
  const [draft, setDraft] = useState<AddWordVariables | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const fieldId = useId()
  const wordsId = useId()

  function add(event: FormEvent) {
    event.preventDefault()
    if (adding.isPending) return
    const said = text.trim()
    const length = characters(said)
    if (length === 0 || length > WORD_MAX) {
      setTextError(length === 0 ? 'wordEmpty' : 'wordTooLong')
      field.current?.focus()
      return
    }
    const word = draft !== null && draft.word.text === said ? draft : { cle: nouvelleCle(), word: { id: crypto.randomUUID(), text: said } }
    setDraft(word)
    adding.mutate(word, {
      onSuccess: () => {
        setText('')
        setDraft(null)
        // Le bouton, retenu pendant l'envoi, a pu perdre le focus : le champ attend le mot suivant.
        field.current?.focus()
      },
    })
  }

  const failure = adding.isError ? refusal(adding.error) : null

  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{help.detail.title}</h1>
      <p className="font-extrabold">{statePhrase(report, false)}</p>
      <Ticket>
        <TicketRow term={help.recap.said}>{report.text ?? help.detail.textErased}</TicketRow>
        <TicketRow term={help.recap.screen}>{isScreen(report.screen) ? screenName(report.screen) : report.screen}</TicketRow>
        <TicketRow term={help.recap.device}>{compte.surSysteme(compte.navigateurs[report.device_browser], compte.systemes[report.device_os])}</TicketRow>
        <TicketRow term={help.recap.version}>{report.app_version}</TicketRow>
        <TicketRow term={help.recap.errors}>
          <span className="break-all">{report.error_refs.join(', ') || help.recap.noErrors}</span>
        </TicketRow>
        {report.has_image && (
          <TicketRow term={help.recap.image}>
            <AttachedImage reportId={report.id} />
          </TicketRow>
        )}
      </Ticket>

      {report.messages.length > 0 && (
        <section aria-labelledby={wordsId} className="flex flex-col gap-2">
          <h2 id={wordsId} className="titre text-titre-s">
            {help.detail.words}
          </h2>
          <ul aria-labelledby={wordsId} className="flex flex-col gap-2">
            {report.messages.map((message) => (
              <li key={message.id} className="bloc px-3 py-2">
                <dl>
                  <dt className="text-note text-gris">{message.author === 'owner' ? help.detail.owner : help.detail.you}</dt>
                  <dd className="break-words whitespace-pre-wrap">{message.body ?? help.detail.wordErased}</dd>
                </dl>
              </li>
            ))}
          </ul>
        </section>
      )}

      {failure !== null && (
        // Un nouvel échec est un nouveau nœud : une alerte dont seul le texte change ne s'annonce pas de façon fiable.
        <div key={adding.submittedAt} role="alert" className="bloc px-3 py-2.5">
          <p className="font-extrabold">{failure.title}</p>
          {failure.text !== null && <p className="text-note">{failure.text}</p>}
        </div>
      )}

      {isFinal(report) ? (
        <p>{help.detail.final}</p>
      ) : (
        <form noValidate onSubmit={add} className="flex flex-col gap-4">
          <div className="champ" data-erreur={textError === null ? undefined : ''}>
            <label htmlFor={fieldId}>{help.detail.wordLabel}</label>
            <textarea
              ref={field}
              id={fieldId}
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setTextError(null)
              }}
              aria-invalid={textError === null ? undefined : true}
              aria-describedby={textError === null ? undefined : `${fieldId}-erreur`}
            />
            {textError !== null && (
              <small id={`${fieldId}-erreur`} role="alert">
                {help.detail[textError]}
              </small>
            )}
          </div>
          <Button type="submit" busy={adding.isPending}>
            {help.detail.add}
          </Button>
          <output className="text-note">{adding.isSuccess ? help.detail.added : ''}</output>
        </form>
      )}
    </Screen>
  )
}
