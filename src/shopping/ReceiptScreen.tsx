import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState, type ChangeEvent, type Ref } from 'react'
import { ErreurApi, ErreurReseau, estRefus } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { optionsEcriture } from '../api/reprises'
import { assistantLimitOptions } from '../api/ressources/assistant'
import {
  changeReceiptLines,
  readReceipt,
  receiptDraftOptions,
  saveReceipt,
  type ReceiptDraft,
  type ReceiptDraftLine,
  type ReceiptLine,
} from '../api/ressources/receipts'
import { shoppingListOptions, type ShoppingList } from '../api/ressources/shopping'
import { formatAmount } from '../budget/amount'
import { StrongPhrase } from '../budget/StrongPhrase'
import { phraseDErreur } from '../etats/phrase-erreur'
import type { Phrase } from '../textes/budget'
import { receipt as texts } from '../textes/receipt'
import { usePopoteResting } from '../today/usePopoteView'
import { Badge } from '../ui/Badge'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { anySheetOpen, focusLost } from '../ui/focus'
import { Fleche } from '../ui/icones'
import { PhotoTooHeavy, PhotoUnreadable, shrinkPhoto } from '../ui/photo'
import { Pot } from '../ui/Pot'
import { ReceiptLineSheet } from './ReceiptLineSheet'

const BACK =
  'lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

type Stage =
  | { kind: 'photo' }
  | { kind: 'reading' }
  | { kind: 'failed'; phrase: Phrase | string; photo: Blob | null }
  | { kind: 'read'; draftId: string }

/** Ce que dit la ligne sous le ticket, après une écriture qui n'a pas fait ce qu'on attendait. */
type Notice = 'changed' | 'gone' | 'failed'

const ILLEGIBLE: ReadonlySet<string> = new Set(['lecture_illisible', 'ticket_illisible'])

/** Le refus d'une lecture ; la photo, quand la redonner telle quelle peut aboutir (l'API rend alors le brouillon déjà lu, sans relire). */
function readingFailure(error: Error, photo: Blob): Extract<Stage, { kind: 'failed' }> {
  const code = error instanceof ErreurApi ? error.code : undefined
  if (code !== undefined && ILLEGIBLE.has(code)) return { kind: 'failed', phrase: texts.failure.illegible, photo: null }
  if (code === 'quota_cuisiner_epuise') return { kind: 'failed', phrase: texts.failure.quotaExhausted, photo: null }
  if (code === 'limite_assistant') return { kind: 'failed', phrase: texts.failure.assistantLimited, photo: null }
  if (code === 'popote_au_repos') return { kind: 'failed', phrase: texts.resting, photo: null }
  if (error instanceof ErreurReseau || (error instanceof ErreurApi && error.status >= 500)) {
    return { kind: 'failed', phrase: texts.failure.unavailable, photo }
  }
  return { kind: 'failed', phrase: phraseDErreur(error).phrase, photo: null }
}

const recognized = (line: ReceiptDraftLine) => line.food_id !== null && !line.needs_check

/** Pourquoi le ticket est à vérifier : l'API ne rend que `needs_check`, vrai aussi pour une ligne sans prix ou un total non lu. */
function checkMention(draft: ReceiptDraft): string {
  const unpriced = draft.lines.filter((line) => line.price_cents === null).length
  if (unpriced > 0) return texts.unpriced(unpriced)
  return draft.total_cents === null ? texts.noTotal : texts.totalOff
}

/** Ce que l'enregistrement apprend aux listes : le prix payé d'un aliment reconnu. Une remise n'a pas d'aliment, et n'en enseigne aucun. */
function learned(draft: ReceiptDraft): 'all' | 'some' | 'none' {
  const paid = draft.lines.filter((line) => line.price_cents !== null && line.price_cents > 0)
  const known = paid.filter((line) => line.food_id !== null).length
  return known === 0 ? 'none' : known === paid.length ? 'all' : 'some'
}

const sent = ({ label, quantity, unit, price_cents }: ReceiptDraftLine): ReceiptLine => ({ label, quantity, unit, price_cents })

/** Le nom de la ligne de la liste que Popote rapproche de la ligne du ticket. */
function nameOnTheList(list: ShoppingList | undefined, lineKey: string | null): string | undefined {
  if (list === undefined || lineKey === null) return undefined
  for (const { lines } of list.aisles) {
    const found = lines.find((line) => line.line_key === lineKey)
    if (found !== undefined) return found.name
  }
  return undefined
}

/**
 * « Scanner le ticket pour apprendre les prix » (spec du monde Cuisiner, § 13) : une photo, réduite sur l'appareil puis lue par l'API ;
 * les lignes lues, rapprochées des aliments et de la liste, se corrigent une à une ; « Enregistrer » apprend les prix au foyer, une
 * fois. Le brouillon n'est qu'à la personne : chaque écriture part à la version vue, et une version périmée le fait relire, sans rien
 * écraser.
 */
export function ReceiptScreen() {
  const queryClient = useQueryClient()
  const [reached, setReached] = useState<Stage>({ kind: 'photo' })
  const [refusal, setRefusal] = useState<string | null>(null)
  const [lastNotice, setNotice] = useState<Notice | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [confetti, setConfetti] = useState({ count: 0, origin: { x: 0, y: 0 } })
  const column = useRef<HTMLDivElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  // « Enregistrer » redonné après un échec garde sa clé tant que la version enregistrée est la même.
  const saving = useRef<{ version: number; key: CleIdempotence } | null>(null)
  // `busy` ne change qu'au rendu suivant : un second toucher dans la même image renvoyait le ticket.
  const recording = useRef(false)
  const picker = useRef<HTMLInputElement>(null)
  const bubble = useRef<HTMLParagraphElement>(null)
  const ticketLines = useRef<HTMLUListElement>(null)
  // Un geste dont la suite retire le bouton touché (la photo, « Réessayer », la ligne retirée) : le focus ne doit pas tomber sur la page.
  const regainFocus = useRef(false)
  const recapId = useId()

  const draftId = reached.kind === 'read' ? reached.draftId : null
  const draftQuery = useQuery({ ...receiptDraftOptions(draftId ?? ''), enabled: draftId !== null })
  // Relu après un refus, le brouillon a pu échoir entre-temps : la photo se reprend (la requête garde, elle, l'ancienne version).
  const lost = estRefus(draftQuery.error, 404, 'brouillon_introuvable')
  const stage: Stage = lost ? { kind: 'photo' } : reached
  const notice = lost ? 'gone' : lastNotice
  const draft = lost ? undefined : draftQuery.data
  const list = useQuery(shoppingListOptions).data
  const resting = usePopoteResting()

  const reading = useMutation<ReceiptDraft, Error, Blob>({
    mutationFn: readReceipt,
    onMutate: () => {
      regainFocus.current = true
      setReached({ kind: 'reading' })
    },
    onSuccess: (read) => {
      queryClient.setQueryData(receiptDraftOptions(read.id).queryKey, read)
      setReached({ kind: 'read', draftId: read.id })
    },
    onError: (error, photo) => {
      if (error instanceof ErreurApi && (error.code === 'popote_au_repos' || error.code === 'limite_assistant')) {
        void queryClient.invalidateQueries({ queryKey: assistantLimitOptions.queryKey })
      }
      setReached(readingFailure(error, photo))
    },
  })

  const written = (changed: ReceiptDraft) => queryClient.setQueryData(receiptDraftOptions(changed.id).queryKey, changed)

  /** Un refus d'écriture : périmée, la version est relue ; disparu, le brouillon fait reprendre la photo. */
  const refused = (id: string, error: Error) => {
    regainFocus.current = true
    if (estRefus(error, 404, 'brouillon_introuvable')) {
      queryClient.removeQueries({ queryKey: receiptDraftOptions(id).queryKey })
      setReached({ kind: 'photo' })
      return setNotice('gone')
    }
    if (error instanceof ErreurApi && error.status === 412) {
      void queryClient.invalidateQueries({ queryKey: receiptDraftOptions(id).queryKey })
      return setNotice('changed')
    }
    // Enregistré entre-temps (depuis l'autre onglet) : relu, il ne se corrige plus.
    if (estRefus(error, 409, 'ticket_deja_enregistre')) return void queryClient.invalidateQueries({ queryKey: receiptDraftOptions(id).queryKey })
    setNotice('failed')
  }

  const change = useMutation({
    ...optionsEcriture((variables: { id: string; version: number; lines: ReceiptLine[]; cle: CleIdempotence }) =>
      changeReceiptLines(variables.id, variables.version, variables.lines, variables.cle),
    ),
    onMutate: () => setNotice(null),
    onSuccess: (changed) => {
      regainFocus.current = true
      written(changed)
    },
    onError: (error, { id }) => refused(id, error),
  })

  const save = useMutation({
    ...optionsEcriture((variables: { draft: ReceiptDraft; cle: CleIdempotence }) =>
      saveReceipt(variables.draft.id, variables.draft.version, variables.cle),
    ),
    onMutate: () => setNotice(null),
    onSettled: () => {
      recording.current = false
    },
    onSuccess: ({ receipt_id }, { draft: saved }) => {
      written({ ...saved, receipt_id })
      // Les confettis partent de « Enregistré ».
      const from = saveButton.current?.getBoundingClientRect()
      const within = column.current?.getBoundingClientRect()
      if (from === undefined || within === undefined) return
      const origin = { x: from.left - within.left + from.width / 2, y: from.top - within.top + from.height / 2 }
      setConfetti(({ count }) => ({ count: count + 1, origin }))
    },
    onError: (error, { draft: saved }) => refused(saved.id, error),
  })

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const [file] = event.target.files ?? []
    // Vidé, le même fichier choisi de nouveau se relit.
    event.target.value = ''
    if (file === undefined) return
    setRefusal(null)
    setNotice(null)
    setPreparing(true)
    try {
      reading.mutate(await shrinkPhoto(file))
    } catch (error) {
      if (error instanceof PhotoTooHeavy) setRefusal(texts.photo.tooHeavy)
      else if (error instanceof PhotoUnreadable) setRefusal(texts.photo.unreadable)
      else throw error
    } finally {
      setPreparing(false)
    }
  }

  /**
   * Le focus perdu va à la dernière ligne du ticket, celle qui précédait la ligne retirée (les lignes se suivent par leur rang : c'est la
   * dernière qui part), sinon à la phrase de Popote, qui dit la suite. Une feuille ouverte le rendra en se fermant (`afterClose`).
   */
  const focusAfterGesture = () => {
    if (!regainFocus.current || anySheetOpen()) return
    regainFocus.current = false
    if (!focusLost()) return
    const target = ticketLines.current?.querySelector<HTMLElement>('li:last-child button') ?? bubble.current
    target?.focus()
  }
  useEffect(focusAfterGesture)

  const busy = change.isPending || save.isPending
  const saved = draft !== undefined && draft.receipt_id !== null

  /** Toutes les lignes repartent, à la version vue : l'API les remplace, puis les rapproche à nouveau. */
  const writeLines = (lines: (current: ReceiptDraft) => ReceiptLine[]) => {
    setSheetOpen(false)
    if (draft === undefined || busy || saved) return
    change.mutate({ id: draft.id, version: draft.version, lines: lines(draft), cle: nouvelleCle() })
  }

  const correct = (index: number, line: ReceiptLine) =>
    writeLines((current) => current.lines.map((each, at) => (at === index ? line : sent(each))))

  const remove = (index: number) => writeLines((current) => current.lines.filter((_, at) => at !== index).map(sent))

  const record = () => {
    if (draft === undefined || busy || saved || recording.current) return
    recording.current = true
    if (saving.current?.version !== draft.version) saving.current = { version: draft.version, key: nouvelleCle() }
    save.mutate({ draft, cle: saving.current.key })
  }

  const asksPhoto = stage.kind === 'photo' || stage.kind === 'failed'
  // Au repos (P9), seule la photo s'éteint : un ticket déjà lu se corrige et s'enregistre sans modèle.
  const asleep = resting && asksPhoto
  const phrase: Phrase | string =
    stage.kind === 'reading'
      ? texts.reading
      : asleep
        ? texts.resting
        : stage.kind === 'failed'
          ? stage.phrase
          : draft !== undefined
            ? saved
              ? texts.savedSaid(learned(draft))
              : texts.recap(draft.lines.filter(recognized).length, draft.lines.filter((line) => line.needs_check).length)
            : texts.take
  const pot: EtatMarmite =
    stage.kind === 'reading' ? 'reflexion' : asleep ? 'sommeil' : stage.kind === 'failed' ? 'inquiet' : saved ? 'joie' : 'repos'
  const retryPhoto = stage.kind === 'failed' && !resting ? stage.photo : null

  return (
    <div className="ecran-nuit relative min-h-dvh overflow-hidden bg-nuit text-papier">
      <div ref={column} className="relative z-10 mx-auto flex w-full max-w-180 flex-col gap-4 px-4 pt-4 pb-8">
        <header className="flex items-center gap-2">
          <Link to="/courses" aria-label={texts.back} className={BACK}>
            <Fleche className="size-5 rotate-180 text-encre" />
          </Link>
          <h1 className="pastille h-11 bg-papier px-3.25 text-texte text-encre shadow-dur-petit">{texts.heading}</h1>
        </header>
        <div className="flex min-h-30 items-center gap-2">
          <Pot etat={pot} className="size-24 shrink-0" />
          <Bubble ref={bubble} announce tabIndex={-1} id={recapId} className="min-w-0 flex-auto text-texte">
            {typeof phrase === 'string' ? phrase : <StrongPhrase phrase={phrase} />}
          </Bubble>
        </div>
        {draft !== undefined && stage.kind === 'read' && (
          <Ticket
            linesRef={ticketLines}
            draft={draft}
            list={list}
            locked={saved}
            busy={busy}
            onPick={(index) => {
              setEditing(index)
              setSheetOpen(true)
            }}
          />
        )}
        <output className="text-note text-papier">{notice === null ? null : texts[notice]}</output>
        {refusal !== null && (
          <p role="alert" className="text-note text-papier">
            {refusal}
          </p>
        )}
        {retryPhoto !== null && (
          <Button variant="jaune" onClick={() => reading.mutate(retryPhoto)}>
            {texts.retry}
          </Button>
        )}
        {asksPhoto && (
          <>
            <Button aria-describedby={recapId} busy={preparing} pause={resting} onClick={() => picker.current?.click()}>
              {texts.takeButton}
            </Button>
            {/* Sans `capture` : le ticket se photographie, ou se choisit parmi les images. */}
            <input
              ref={picker}
              type="file"
              aria-label={texts.takeButton}
              accept="image/jpeg,image/png,image/webp"
              hidden
              disabled={preparing || resting}
              onChange={(event) => void choose(event)}
            />
          </>
        )}
        {draft !== undefined && stage.kind === 'read' && (
          <Button ref={saveButton} busy={save.isPending} pause={saved || change.isPending} onClick={record}>
            {saved ? texts.saved : texts.save}
          </Button>
        )}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
      {draft !== undefined && editing !== null && (
        <ReceiptLineSheet
          line={draft.lines[editing] ?? null}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onChange={(line) => correct(editing, line)}
          onRemove={() => remove(editing)}
          afterClose={focusAfterGesture}
        />
      )}
    </div>
  )
}

interface TicketProps {
  linesRef: Ref<HTMLUListElement>
  draft: ReceiptDraft
  list: ShoppingList | undefined
  /** Enregistré : les lignes ne se touchent plus. */
  locked: boolean
  busy: boolean
  onPick: (index: number) => void
}

/** Le ticket tel qu'il est lu, sur son papier : reconnu en menthe, à vérifier en rose (§ 13). */
function Ticket({ linesRef, draft, list, locked, busy, onPick }: TicketProps) {
  const storeId = useId()
  return (
    // L'écran de nuit écrit en blanc : le ticket, sur son papier, pose son encre (comme l'en-tête et la bulle).
    <section aria-labelledby={storeId} className="rounded-moyen bg-papier p-4 text-texte text-encre shadow-dur">
      <h2 id={storeId} className="titre">
        {draft.store ?? texts.heading}
      </h2>
      <ul ref={linesRef} aria-label={texts.label} className="mt-3 flex flex-col gap-1">
        {draft.lines.map((line, index) => (
          <li key={index}>
            <TicketLine line={line} onTheList={nameOnTheList(list, line.line_key)} locked={locked} busy={busy} onPick={() => onPick(index)} />
          </li>
        ))}
      </ul>
      <p className="mt-3 flex justify-between border-t-[length:var(--trait)] border-dashed border-encre pt-2 font-bold">
        <span>{texts.total}</span>
        {draft.total_cents !== null && <span>{formatAmount(draft.total_cents)}</span>}
      </p>
      {draft.needs_check && <p className="mt-1 text-note">{checkMention(draft)}</p>}
    </section>
  )
}

interface TicketLineProps {
  line: ReceiptDraftLine
  onTheList: string | undefined
  locked: boolean
  busy: boolean
  onPick: () => void
}

function TicketLine({ line, onTheList, locked, busy, onPick }: TicketLineProps) {
  const detailsId = useId()
  const tone = line.needs_check ? 'bg-rose-pale' : recognized(line) ? 'bg-menthe-pale' : undefined
  const price = line.price_cents === null ? texts.noPrice : formatAmount(line.price_cents)
  // Reconnue, la ligne n'est que teintée sur le papier, comme dans la maquette : les mots sont là pour qui ne voit pas la teinte.
  const details = [
    ...(!line.needs_check && recognized(line) ? [texts.recognized] : []),
    ...(onTheList === undefined ? [] : [texts.onTheList(onTheList)]),
  ].join(', ')
  const content = (
    <>
      {/* Les espaces ne comptent pas entre les blocs d'un flex ; ils séparent les mots pour qui lit le texte de la ligne. */}
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="break-words">{line.label}</span>{' '}
        {line.needs_check && <Badge tone="rose">{texts.toCheck}</Badge>}
      </span>{' '}
      <span className="shrink-0 tabular-nums">{price}</span>
    </>
  )
  // Hors du bouton, que son nom ne dise que ce qui se voit (WCAG 2.5.3) : axe compte pour visible le texte caché d'un bouton.
  const described = details !== '' && (
    <span id={detailsId} className="sr-seul">
      {details}
    </span>
  )
  const layout = `flex min-h-11 w-full items-center justify-between gap-3 rounded-petit px-2 py-1 text-left ${tone ?? ''}`
  if (locked)
    return (
      <div className={layout}>
        {content}
        {described}
      </div>
    )
  return (
    <>
      <button
        type="button"
        aria-label={texts.correct(line.label, line.needs_check, price)}
        aria-describedby={details === '' ? undefined : detailsId}
        aria-disabled={busy || undefined}
        className={layout}
        onClick={() => {
          if (!busy) onPick()
        }}
      >
        {content}
      </button>
      {described}
    </>
  )
}
