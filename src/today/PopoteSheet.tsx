import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import * as m from 'motion/react-m'
import { Fragment, useState, type FormEvent, type ReactNode } from 'react'
import { assistantLimitOptions, todayThreadOptions, type AssistantLimit, type Block, type Segment, type Thread, type TurnReply } from '../api/ressources/assistant'
import { StrongPhrase } from '../budget/StrongPhrase'
import { formatTime } from '../cooking/phrases'
import { annonces } from '../textes/marmite'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Croix } from '../ui/icones'
import { variantesEntree, variantesPoint } from '../ui/mouvement'
import { Pot } from '../ui/Pot'
import { Sheet } from '../ui/Sheet'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { parisDay, shiftDay } from '../week/days'
import { destinationOf } from './popote-screen'
import { RecapBlock } from './RecapBlock'
import { useConversation, type Conversation } from './usePopote'

const words = texts.popote

/**
 * La feuille de Popote (spec § 6, § 8) : la marmite, un titre et sa ligne, le fil du jour (un `log`) avec ses récapitulatifs et le
 * bouton de la dernière réponse, les raccourcis et le champ. Un récapitulatif à la fin du fil replie les raccourcis. Popote au
 * repos (sa limite atteinte) s'endort : le champ se ferme, le reste de l'appli marche. Le micro de la feuille vient avec le mode
 * vocal (H7).
 *
 * Chaque ouverture a son titre, sa ligne et ses raccourcis (§ 6) : ceux de la barre par défaut. Des raccourcis donnés restent quand
 * Popote se repose (une habitude se note sans elle) ; `null` les replie. `children` se pose dans le fil, après le fil du jour.
 */
export function PopoteSheet({
  open,
  onClose,
  heading = { title: words.title, line: words.line },
  shortcuts,
  children,
}: {
  open: boolean
  onClose: () => void
  heading?: { title: string; line: string }
  shortcuts?: ReactNode
  children?: ReactNode
}) {
  const { exchange, action, send, retry } = useConversation()
  const { data: thread = null, isLoading: threadLoading } = useQuery({ ...todayThreadOptions, enabled: open })
  const { data: limit } = useQuery({ ...assistantLimitOptions, enabled: open })
  const resting = limit?.mode === 'rest'
  const backTime = resting ? backTomorrowAt(limit) : null
  const waiting = exchange?.status === 'waiting'
  const endsOnBlock = (thread?.messages.at(-1)?.block_ref ?? null) !== null
  const barShortcuts =
    resting || endsOnBlock
      ? null
      : words.shortcuts.map((shortcut) => (
          <Button key={shortcut} size="petit" variant="blanc" pause={waiting} onClick={() => send(shortcut)}>
            {shortcut}
          </Button>
        ))
  const shownShortcuts = shortcuts === undefined ? barShortcuts : shortcuts
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={resting ? words.resting.title : heading.title}
      header={(title) => (
        <div className="flex items-center gap-2.5">
          <Pot etat={potState(resting, exchange)} annonce={announcement(resting, backTime, waiting && exchange?.reply === null)} className="size-21 shrink-0" />
          <div className="min-w-0">
            {title}
            {resting ? backTime !== null && <p className="text-gris">{words.resting.backTomorrow(backTime)}</p> : <p className="text-gris">{heading.line}</p>}
          </div>
          <button
            type="button"
            aria-label={words.close}
            onClick={onClose}
            className="ml-auto grid size-11 shrink-0 cursor-pointer place-items-center self-start rounded-petit border-0 bg-transparent p-0 text-encre focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-encre"
          >
            <Croix className="size-6.5" />
          </button>
        </div>
      )}
    >
      <div role="log" aria-busy={threadLoading} className="flex flex-col gap-2.5 py-4">
        {thread?.messages.map((message, index) => {
          const block = blockOf(thread, message.block_ref)
          return (
            // L'index est la clé : le tour qui entre dans le fil garde ses nœuds, et le `log` ne le réannonce pas.
            // oxlint-disable-next-line react/no-array-index-key -- les messages d'un fil ne bougent jamais, ils s'ajoutent à la fin
            <Fragment key={index}>
              <Bubble from={message.role === 'person' ? 'person' : 'popote'} segments={message.segments} />
              {block !== null && (
                <Bubble from="popote">
                  <RecapBlock threadId={thread.id} block={block} />
                </Bubble>
              )}
            </Fragment>
          )
        })}
        {children}
        {exchange && <Bubble key="request" from="person" segments={[{ t: 'txt', v: exchange.request.text }]} />}
        {exchange?.status === 'waiting' && (exchange.reply === null ? <Dots key="dots" /> : <Bubble key="reply" from="popote" segments={exchange.reply} />)}
        {exchange?.status === 'failed' && (
          <Bubble key="failed" from="popote">
            <StrongPhrase phrase={words.failed} />
            <Button size="petit" variant="blanc" className="mt-2.5 block" onClick={retry}>
              {words.retry}
            </Button>
          </Bubble>
        )}
        {exchange === null && action !== null && <ReplyAction key="action" action={action} onGo={onClose} />}
        {resting && (
          <Bubble key="resting" from="popote">
            <StrongPhrase phrase={backTime === null ? words.resting.later : words.resting.tomorrow} />
          </Bubble>
        )}
      </div>
      {shownShortcuts !== null && <div className="flex flex-wrap gap-2">{shownShortcuts}</div>}
      <RequestForm disabled={resting} onSend={send} />
    </Sheet>
  )
}

/** Le bloc que montre un message : seuls le bloc en attente et le dernier bloc du fil viennent avec lui, entiers. */
function blockOf(thread: Thread, ref: Thread['messages'][number]['block_ref']): Block | null {
  if (ref === null) return null
  return [thread.pending_block, thread.last_block].find((block) => block?.id === ref.id) ?? null
}

/**
 * Le bouton de la dernière réponse (spec § 6) : il emmène vers un écran et ferme la feuille ; ou la question qu'elle pose, avec ses
 * choix. Un écran hors de la liste fermée n'a pas de bouton.
 */
function ReplyAction({ action, onGo }: { action: NonNullable<TurnReply['action']>; onGo: () => void }) {
  const navigate = useNavigate()
  const choices = action.type === 'go' ? [action] : action.choices
  const buttons = choices.flatMap((choice, index) => {
    const href = destinationOf(choice)
    if (href === null) return []
    const go = () => {
      onGo()
      void navigate({ href })
    }
    return (
      // oxlint-disable-next-line react/no-array-index-key -- les choix d'une réponse ne bougent pas
      <Button key={index} size="petit" variant="blanc" onClick={go}>
        {choice.title}
      </Button>
    )
  })
  if (action.type === 'go') return buttons.length === 0 ? null : <div className="mr-8 flex flex-wrap gap-2 self-start">{buttons}</div>
  return (
    <Bubble from="popote">
      <strong>{action.question}</strong>
      {buttons.length > 0 && <div className="mt-2.5 flex flex-wrap gap-2">{buttons}</div>}
    </Bubble>
  )
}

function RequestForm({ disabled, onSend }: { disabled: boolean; onSend: (text: string) => boolean }) {
  const [text, setText] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    if (onSend(text)) setText('')
  }
  return (
    <form onSubmit={submit} className="sticky bottom-0 mt-3 bg-papier pt-2">
      <div className="champ">
        <input
          type="text"
          aria-label={words.request}
          placeholder={words.placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_LENGTH}
          autoComplete="off"
          enterKeyHint="send"
          disabled={disabled}
          // Ouvrir la feuille, c'est vouloir parler : le dialogue donne le focus au champ (sinon à la croix, quand Popote se repose).
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- le focus initial d'un dialogue modal, posé par `showModal()`
          autoFocus={!disabled}
        />
      </div>
    </form>
  )
}

// La longueur d'une demande que l'API accepte (`TurnRequest.text`).
const MAX_LENGTH = 2000

export function Bubble({ from, segments, children }: { from: 'person' | 'popote'; segments?: Segment[]; children?: ReactNode }) {
  const reduced = useMouvementReduit()
  const { initial, animate, transition } = variantesEntree(0, reduced)
  return (
    <m.div
      data-from={from}
      initial={initial}
      animate={animate}
      transition={transition}
      className={classes(
        'rounded-bouton border-[length:var(--trait)] border-encre px-3.5 py-2.5 shadow-dur-petit',
        from === 'person' ? 'ml-8 self-end bg-jaune-pale' : 'mr-8 self-start bg-papier',
      )}
    >
      {segments?.map((segment, index) =>
        // oxlint-disable-next-line react/no-array-index-key -- les segments d'un message ne bougent pas
        segment.t === 'gras' ? <strong key={index}>{segment.v}</strong> : <span key={index}>{segment.v}</span>,
      )}
      {children}
    </m.div>
  )
}

export function Dots() {
  const reduced = useMouvementReduit()
  return (
    <div data-waiting aria-hidden="true" className="mr-8 flex gap-1.25 self-start rounded-bouton border-[length:var(--trait)] border-encre bg-papier px-3.5 py-3.5 shadow-dur-petit">
      {[0, 1, 2].map((rank) => (
        <m.i key={rank} className="size-2.25 rounded-pastille bg-encre" {...variantesPoint(rank, reduced)} />
      ))}
    </div>
  )
}

function potState(resting: boolean, exchange: Conversation['exchange']): EtatMarmite {
  if (resting) return 'sommeil'
  if (exchange?.status === 'failed') return 'inquiet'
  if (exchange?.status === 'waiting') return exchange.reply === null ? 'reflexion' : 'parole'
  return 'repos'
}

/**
 * Ce que la marmite annonce : qu'elle cherche (le `log` dira la réponse), et le repos jusqu'à demain par sa propre phrase, jamais par
 * celle du réveil. Un retour plus lointain n'a pas de phrase dans la spec : la marmite se tait, le titre le dit. Une phrase vide
 * garde la région, pour que la suivante soit annoncée.
 */
function announcement(resting: boolean, backTime: string | null, thinking: boolean): string {
  if (resting) return backTime === null ? '' : words.resting.announce
  return thinking ? annonces.reflexion : ''
}

/** L'heure du retour de Popote (« 6 h ») s'il est demain, jour de Paris ; sinon rien (la spec ne connaît que « demain »). */
function backTomorrowAt({ back_at: backAt }: AssistantLimit): string | null {
  if (backAt === null) return null
  return parisDay(backAt) === shiftDay(parisDay(new Date().toISOString()), 1) ? formatTime(backAt) : null
}
