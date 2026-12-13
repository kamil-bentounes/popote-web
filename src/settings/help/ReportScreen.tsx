import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { estRefus } from '../../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../../api/idempotence'
import { recentErrors } from '../../api/recent-errors'
import { appareilsOptions } from '../../api/ressources/appareils'
import { useSendReport, type BugReportRequest, type ChosenImage } from '../../api/ressources/bug-reports'
import { frontVersionOptions } from '../../api/ressources/version'
import { phraseDErreur } from '../../etats/phrase-erreur'
import { compte } from '../../textes/compte'
import { help } from '../../textes/help'
import { Bubble } from '../../ui/Bubble'
import { Button } from '../../ui/Button'
import { Pot } from '../../ui/Pot'
import { Screen } from '../../ui/Screen'
import { Stamp } from '../../ui/Stamp'
import { SUBJECT_SCREEN } from '../SettingsSubject'
import { checkImage, type ImageCheck } from './image'
import { screenName, type ScreenCode } from './screens'

const TEXT_MIN = 5
const TEXT_MAX = 1000
// Ce qui part quand la version du front ne se lit pas : la forme que l'API attend, et ce que le ticket montre.
const UNKNOWN_VERSION = 'inconnue'

/** La longueur que l'API compte : des caractères, non les unités de JavaScript (un emoji en vaut deux). */
const characters = (text: string) => [...text].length

/** Le signalement tel qu'il partira, figé à « Continuer » : le ticket le montre, l'envoi le rejoue sans y toucher. */
interface Draft {
  cle: CleIdempotence
  report: BugReportRequest
}

type Step = 'tell' | 'recap' | 'sent'
type ImageRefusal = Extract<ImageCheck, { ok: false }>['reason']

function useDeviceName() {
  const { data } = useQuery(appareilsOptions)
  const current = data?.find((device) => device.current)
  return current === undefined ? help.recap.thisDevice : compte.surSysteme(compte.navigateurs[current.browser], compte.systemes[current.os])
}

// Le double de la hauteur montrée (`max-h-48`) : net sur un écran dense, sans garder en mémoire une capture entière.
const PREVIEW_HEIGHT = 384

/**
 * L'image choisie, dessinée et non posée par une adresse : rien de ce que la personne choisit ne devient un attribut de la page. L'image
 * décodée est rendue au navigateur dès qu'elle est dessinée, ou abandonnée si une autre l'a remplacée entre-temps.
 */
function ImagePreview({ file }: { file: File }) {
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
      aria-label={help.recap.imageAlt}
      className="h-auto max-h-48 w-auto max-w-full rounded-[10px] border-[length:var(--trait)] border-encre"
    />
  )
}

function TicketRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-1.5">
      <dt className="text-note text-gris">{term}</dt>
      <dd className="font-extrabold break-words whitespace-pre-wrap">{children}</dd>
    </div>
  )
}

/** Ce qu'un envoi en échec dit : les deux refus du parcours ont leur phrase, le reste celle de son état commun. */
function refusal(error: Error) {
  if (estRefus(error, 429, 'quota_signalements')) return help.refused.dailyQuota
  if (estRefus(error, 409, 'trop_de_signalements_ouverts')) return help.refused.tooManyOpen
  const { phrase, aide } = phraseDErreur(error)
  return { title: phrase, text: aide }
}

/**
 * « Signaler un bug » (spec § 10.1) : la personne dit ce qui s'est passé, Popote récapitule ce qui part (le ticket est le signalement
 * lui-même, rien n'y est ajouté à l'envoi), puis « Merci ! ». Une image n'est jointe que si la personne la choisit. Le signalement porte
 * son identifiant et sa clé dès « Continuer » : un nouvel « Envoyer » après un échec, ou « Modifier » sans changer le texte, rejoue le
 * même, sans doublon.
 */
export function ReportScreen({ screen }: { screen: ScreenCode }) {
  const [step, setStep] = useState<Step>('tell')
  const [text, setText] = useState('')
  const [textError, setTextError] = useState<'tooShort' | 'tooLong' | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [image, setImage] = useState<ChosenImage | null>(null)
  const [imageRefusal, setImageRefusal] = useState<ImageRefusal | null>(null)
  const [imageRefused, setImageRefused] = useState(false)
  const version = useQuery(frontVersionOptions)
  const deviceName = useDeviceName()
  const sending = useSendReport()
  const bubble = useRef<HTMLParagraphElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const fieldId = useId()
  const ticketId = useId()

  // Chaque étape remplace la précédente : le focus va à ce que Popote dit, ou au champ quand on revient l'écrire.
  const shownStep = useRef(step)
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    ;(step === 'tell' ? field.current : bubble.current)?.focus()
  }, [step])

  function proceed(event: FormEvent) {
    event.preventDefault()
    const said = text.trim()
    const length = characters(said)
    if (length < TEXT_MIN || length > TEXT_MAX) {
      setTextError(length < TEXT_MIN ? 'tooShort' : 'tooLong')
      field.current?.focus()
      return
    }
    if (draft === null || draft.report.text !== said) {
      setDraft({
        cle: nouvelleCle(),
        report: { id: crypto.randomUUID(), text: said, screen, app_version: version.data ?? UNKNOWN_VERSION, error_refs: [...recentErrors.list()] },
      })
    }
    setStep('recap')
  }

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])]
    const check = await checkImage(files)
    const [file] = files
    if (check.ok && file !== undefined) {
      setImage({ file, type: check.type })
      setImageRefusal(null)
    } else if (!check.ok) {
      setImageRefusal(check.reason)
    }
  }

  function send() {
    if (draft === null) return
    sending.mutate(
      { ...draft, image },
      {
        onSuccess: (result) => {
          setImageRefused(result.imageRefused !== null)
          setStep('sent')
        },
      },
    )
  }

  function edit() {
    sending.reset()
    setStep('tell')
  }

  const failure = sending.isError ? refusal(sending.error) : null

  return (
    <Screen className={SUBJECT_SCREEN}>
      <h1 className="titre text-titre-m">{help.report}</h1>
      <div className="relative flex items-center gap-2">
        <Pot etat={step === 'sent' ? 'joie' : 'parole'} className="size-21 shrink-0" />
        <Bubble ref={bubble} tabIndex={-1} className="min-w-0 flex-auto text-texte outline-none">
          {step === 'tell' && (
            <>
              <span className="titre block">{help.tell.title}</span>
              <span>{help.tell.question}</span>
            </>
          )}
          {step === 'recap' && (
            <>
              <span className="titre block">{help.recap.title}</span>
              <span>{help.recap.to}</span>
            </>
          )}
          {step === 'sent' && (
            <>
              <span className="titre block">{help.sent.title}</span>
              <span>{help.sent.text}</span>
            </>
          )}
        </Bubble>
        {step === 'sent' && (
          <Stamp className="absolute -top-3 right-2 px-1.5 py-0 text-pastille whitespace-nowrap">{help.sent.stamp}</Stamp>
        )}
      </div>

      {step === 'tell' && (
        <form noValidate onSubmit={proceed} className="flex flex-col gap-4">
          <div className="champ" data-erreur={textError === null ? undefined : ''}>
            <label htmlFor={fieldId}>{help.tell.label}</label>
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
                {help.tell[textError]}
              </small>
            )}
          </div>
          <Button type="submit">{help.tell.next}</Button>
        </form>
      )}

      {step === 'recap' && draft !== null && (
        <>
          <section aria-labelledby={ticketId} className="bloc flex flex-col px-3 pt-2.5 pb-3">
            <h2 id={ticketId} className="titre border-b-[3px] border-dashed border-encre pb-1.5 text-titre-s">
              {help.recap.ticket}
            </h2>
            <dl className="flex flex-col divide-y-[length:var(--trait-fin)] divide-filet">
              <TicketRow term={help.recap.said}>{draft.report.text}</TicketRow>
              <TicketRow term={help.recap.screen}>{screenName(screen)}</TicketRow>
              <TicketRow term={help.recap.device}>{deviceName}</TicketRow>
              <TicketRow term={help.recap.version}>{draft.report.app_version}</TicketRow>
              <TicketRow term={help.recap.errors}>
                <span className="break-all">{draft.report.error_refs.join(', ') || help.recap.noErrors}</span>
              </TicketRow>
              <TicketRow term={help.recap.image}>
                {image === null ? (
                  <>
                    <Button variant="blanc" size="petit" onClick={() => imageInput.current?.click()}>
                      {help.recap.attach}
                    </Button>
                    {/* Ni `capture` ni `multiple` : une image que la personne choisit, jamais prise d'office. */}
                    <input ref={imageInput} type="file" accept="image/jpeg,image/png" hidden onChange={(event) => void choose(event)} />
                  </>
                ) : (
                  <span className="flex flex-col items-start gap-2">
                    <ImagePreview file={image.file} />
                    <Button variant="blanc" size="petit" onClick={() => setImage(null)}>
                      {help.recap.removeImage}
                    </Button>
                  </span>
                )}
              </TicketRow>
            </dl>
            {imageRefusal !== null && (
              <p role="alert" className="text-note text-erreur">
                {help.recap.imageRefused[imageRefusal]}
              </p>
            )}
            <p className="mt-1 text-note text-gris">{help.recap.imageWarning}</p>
          </section>
          <div className="flex flex-col gap-1 text-note text-gris">
            <p>{help.recap.onlyWhat}</p>
            <p>{help.recap.noAdditions}</p>
            <p>{help.recap.ownTools}</p>
          </div>
          {failure !== null && (
            // Un nouvel échec est un nouveau nœud : une alerte dont seul le texte change ne s'annonce pas de façon fiable.
            <div key={sending.submittedAt} role="alert" className="bloc px-3 py-2.5">
              <p className="font-extrabold">{failure.title}</p>
              {failure.text !== null && <p className="text-note">{failure.text}</p>}
            </div>
          )}
          <div className="flex gap-3">
            <Button className="flex-1" busy={sending.isPending} onClick={send}>
              {help.recap.send}
            </Button>
            <Button className="flex-1" variant="blanc" disabled={sending.isPending} onClick={edit}>
              {help.recap.edit}
            </Button>
          </div>
        </>
      )}

      {step === 'sent' && (
        <>
          {imageRefused && <p>{help.sent.withoutImage}</p>}
          <Link to="/reglages/aide" className="lien self-start">
            {help.sent.back}
          </Link>
        </>
      )}
    </Screen>
  )
}
