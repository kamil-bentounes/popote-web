import { useNavigate, useRouterState } from '@tanstack/react-router'
import * as m from 'motion/react-m'
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type FormEvent, type ReactNode, type Ref } from 'react'
import { flushSync } from 'react-dom'
import type { Block, Segment, Thread, ThreadMessage } from '../api/ressources/assistant'
import { StrongPhrase } from '../budget/StrongPhrase'
import { screenCode } from '../settings/help/screen-code'
import { annonces } from '../textes/marmite'
import { today as texts } from '../textes/today'
import { Button } from '../ui/Button'
import { classes } from '../ui/classes'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Croix } from '../ui/icones'
import { variantesEntree, variantesPoint } from '../ui/mouvement'
import { Pot } from '../ui/Pot'
import { focusArrival } from '../ui/focusArrival'
import { Sheet } from '../ui/Sheet'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { blockOf, type Back } from './assistant-view'
import { UnreadableBlock } from './BlockFrame'
import { ChargesBlock } from './ChargesBlock'
import { FactBlock } from './FactBlock'
import { MicrophoneButton } from './MicrophoneButton'
import { readMoney } from './money'
import { MoneyBlock } from './MoneyBlock'
import { NotThat } from './NotThat'
import { destinationOf } from './popote-screen'
import { RecapBlock } from './RecapBlock'
import { Segments } from './Segments'
import { readSetting } from './setting'
import { SettingBlock } from './SettingBlock'
import { useFollowThread } from './useFollowThread'
import type { Conversation, Target } from './usePopote'
import { usePopoteView, type PopoteView } from './usePopoteView'
import { VoiceMode } from './VoiceMode'

const words = texts.popote

/**
 * La feuille de Popote (spec § 6, § 8) : la marmite, un titre et sa ligne, le fil du jour (un `log`) avec ses récapitulatifs et le
 * bouton de la dernière réponse, les raccourcis, le champ et le micro, qui ouvre le mode vocal par-dessus la feuille. Un
 * récapitulatif à la fin du fil replie les raccourcis. Popote au repos (sa limite atteinte) s'endort : le champ et le micro se
 * ferment, le reste de l'appli marche. Sur PC, la barre laisse la place à la colonne (`PopoteColumn`), faite des mêmes morceaux.
 *
 * Chaque ouverture a son titre, sa ligne et ses raccourcis (§ 6) : ceux de la barre par défaut. Des raccourcis donnés restent quand
 * Popote se repose (une habitude se note sans elle) ; `null` les replie. `children` se pose dans le fil, après le fil du jour.
 * `target` : ce qu'on écrit parle de ce repas (le rattrapage d'un repas passé), et non de celui de l'accueil.
 */
export function PopoteSheet({
  open,
  onClose,
  afterClose,
  heading = { title: words.title, line: words.line },
  shortcuts,
  target,
  children,
}: {
  open: boolean
  onClose: () => void
  /** La feuille a fini de se fermer, le focus rendu à ce qui l'a ouverte (voir `Sheet`). */
  afterClose?: () => void
  heading?: { title: string; line: string }
  shortcuts?: ReactNode
  target?: Target
  children?: ReactNode
}) {
  const view = usePopoteView(open)
  const field = useRef<HTMLInputElement>(null)
  const end = useFollowThread(view)
  const microphone = useRef<HTMLButtonElement>(null)
  const [voiceOpen, setVoiceOpen] = useState(false)
  // Un bloc qui emmène ailleurs ferme la feuille pendant la navigation : le dialogue rendrait le focus à la barre après que la coque
  // l'a donné au nouvel écran. La feuille fermée le rend donc à l'écran d'arrivée.
  const went = useRef(false)
  const go = () => {
    went.current = true
    onClose()
  }
  // Rouverte avant la fin de sa sortie, la feuille ne finit pas de se fermer : la prochaine fermeture n'emmène nulle part.
  useEffect(() => {
    if (open) went.current = false
  }, [open])
  const closed = () => {
    afterClose?.()
    if (!went.current) return
    went.current = false
    focusArrival()
  }
  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        afterClose={closed}
        // Ouvrir la feuille, c'est vouloir parler : le focus va au champ ; Popote au repos, le champ fermé ne le prend pas et il reste à la croix.
        initialFocus={field}
        title={view.resting ? words.resting.title : heading.title}
        header={(title) => (
          <PopoteHeading view={view} title={title} line={heading.line}>
            <button
              type="button"
              aria-label={words.close}
              onClick={onClose}
              className="ml-auto grid size-11 shrink-0 cursor-pointer place-items-center self-start rounded-petit border-0 bg-transparent p-0 text-encre focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-encre"
            >
              <Croix className="size-6.5" />
            </button>
          </PopoteHeading>
        )}
      >
        <PopoteThread view={view} onGo={go} focusField={() => field.current?.focus()} className="py-4">
          {children}
        </PopoteThread>
        {shortcuts === undefined ? <BarShortcuts view={view} /> : shortcuts !== null && <Shortcuts>{shortcuts}</Shortcuts>}
        <RequestForm ref={field} disabled={view.resting} onSend={(text) => view.send(text, { target })} className="sticky bottom-0 mt-3 flex items-center gap-2.5 bg-papier pt-2">
          {/* Le mode vocal parle du repas de l'accueil : une saisie visée sur un autre repas s'écrit. */}
          {target === undefined && <MicrophoneButton ref={microphone} disabled={view.resting} onClick={() => setVoiceOpen(true)} />}
        </RequestForm>
        {/* Le bout du fil est après le champ, collé en bas de la feuille : au-dessus, il cacherait la dernière bulle. */}
        <div ref={end} />
      </Sheet>
      {voiceOpen && (
        <VoiceMode
          onClose={() => {
            setVoiceOpen(false)
            microphone.current?.focus()
          }}
          onWrite={() => {
            // Le mode vocal est un dialogue modal au-dessus de la feuille : le champ ne prend le focus qu'une fois le dialogue parti.
            flushSync(() => setVoiceOpen(false))
            field.current?.focus()
          }}
        />
      )}
    </>
  )
}

/** La marmite, le titre et sa ligne ; endormie, l'heure de son retour à la place de la ligne. `children` ferme la rangée. */
export function PopoteHeading({ view, title, line, children }: { view: PopoteView; title: ReactNode; line: string; children?: ReactNode }) {
  const { resting, back, exchange } = view
  const thinking = exchange?.status === 'waiting' && exchange.reply === null
  return (
    <div className="flex items-center gap-2.5">
      <Pot etat={potState(resting, exchange)} annonce={announcement(resting, back, thinking)} className="size-21 shrink-0" />
      <div className="min-w-0">
        {title}
        {resting ? back !== null && <p className="text-gris">{words.resting.back(back.time, back.tomorrow)}</p> : <p className="text-gris">{line}</p>}
      </div>
      {children}
    </div>
  )
}

/** Les raccourcis de la barre, repliés quand Popote se repose ou qu'un récapitulatif finit le fil. */
export function BarShortcuts({ view: { resting, thread, exchange, send } }: { view: PopoteView }) {
  const endsOnBlock = thread != null && shownBlockOf(thread, thread.messages.at(-1)?.block_ref ?? null) !== null
  if (resting || endsOnBlock) return null
  return (
    <Shortcuts>
      {words.shortcuts.map((shortcut) => (
        <Button key={shortcut} size="petit" variant="blanc" pause={exchange?.status === 'waiting'} onClick={() => send(shortcut)}>
          {shortcut}
        </Button>
      ))}
    </Shortcuts>
  )
}

// Un raccourci est souvent le nom d'un plat : d'un seul long mot, il se coupe avec un trait d'union plutôt que de sortir de la feuille.
function Shortcuts({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2 wrap-anywhere hyphens-auto">{children}</div>
}

// `onGo` : le bloc emmène vers un écran ; `onModify` : il rend le champ, pour redire ce qu'il a compris.
type BlockView = ComponentType<{ threadId: string; block: Block; onGo?: () => void; onModify?: () => void }>

interface BlockKind {
  View: BlockView
  /** La phrase que le bloc montre lui-même, et que le serveur écrit aussi dans le message qui le porte. */
  phrase?: (content: unknown) => Segment[] | undefined
}

const moneyPhrase = (content: unknown) => readMoney(content)?.summary

const BLOCK_KINDS: Record<Block['kind'], BlockKind> = {
  recapitulatif: { View: RecapBlock },
  fait: { View: FactBlock },
  reglage: { View: SettingBlock, phrase: (content) => readSetting(content)?.summary },
  charges: { View: ChargesBlock },
  depense: { View: MoneyBlock, phrase: moneyPhrase },
  avance: { View: MoneyBlock, phrase: moneyPhrase },
}

// Un genre que l'API a ajouté depuis cette version de l'écran : le fil dit qu'il ne sait pas le montrer, rien ne se valide.
const UNKNOWN_KIND: BlockKind = { View: UnreadableBlock }

/** Le bloc que montre un message, et comment le montrer. */
function shownBlockOf(thread: Thread, ref: Thread['messages'][number]['block_ref']): { block: Block; kind: BlockKind } | null {
  const block = blockOf(thread, ref)
  if (block === null) return null
  return { block, kind: Object.hasOwn(BLOCK_KINDS, block.kind) ? BLOCK_KINDS[block.kind] : UNKNOWN_KIND }
}

/**
 * Le message sans la phrase du bloc qu'il porte, quand il finit par elle : le bloc la dit déjà. Ce qui la précède (l'avis du mode
 * réduit) reste. Les textes se comparent sans le gras : le serveur fond l'avis et la phrase en segments différents.
 */
function withoutBlockPhrase(segments: Segment[], phrase: Segment[]): Segment[] {
  const text = segments.map((segment) => segment.v).join('')
  const ending = phrase.map((segment) => segment.v).join('')
  if (ending === '' || !text.endsWith(ending)) return segments
  let left = text.length - ending.length
  return segments.flatMap((segment) => {
    const kept = segment.v.slice(0, Math.max(left, 0))
    left -= segment.v.length
    return kept.trim() === '' ? [] : [{ ...segment, v: kept }]
  })
}

/**
 * Le fil (un `log`) : le fil du jour avec ses récapitulatifs, `children`, le tour en cours ou en panne, le bouton de la dernière
 * réponse (`onGo` quand il emmène vers un écran), « Ce n'est pas ça » sous une réponse de la session et le message du repos.
 * `focusField` rend le champ : à un bloc à redire, et après « Réessayer », qui s'en va sous le focus. `end` : le repère de son bout,
 * quand le fil défile seul (la colonne).
 */
export function PopoteThread({
  view,
  onGo,
  focusField,
  end,
  className,
  children,
}: {
  view: PopoteView
  onGo?: () => void
  focusField?: () => void
  end?: Ref<HTMLDivElement>
  className?: string
  children?: ReactNode
}) {
  const { thread, threadLoading, exchange, answered, retry, resting, back } = view
  const last = thread?.messages.at(-1)
  // Le bouton de la dernière réponse, gardé au fil comme au tour : le prochain envoi l'efface.
  const action = exchange === null && last?.role === 'assistant' ? last.action : null
  const keys = messageKeys(thread?.messages ?? [])
  return (
    <div role="log" aria-busy={threadLoading} className={classes('flex flex-col gap-2.5', className)}>
      {thread?.messages.map((message, index) => {
        const shown = shownBlockOf(thread, message.block_ref)
        const phrase = shown?.kind.phrase?.(shown.block.content)
        const segments = phrase === undefined ? message.segments : withoutBlockPhrase(message.segments, phrase)
        return (
          <Fragment key={keys[index]}>
            {segments.length > 0 && <Bubble from={message.role === 'person' ? 'person' : 'popote'} segments={segments} />}
            {shown !== null && (
              <Bubble from="popote">
                <shown.kind.View threadId={thread.id} block={shown.block} onGo={onGo} onModify={focusField} />
              </Bubble>
            )}
          </Fragment>
        )
      })}
      {children}
      {exchange && <Bubble key="request" from="person" segments={[{ t: 'txt', v: exchange.request.text }]} />}
      {exchange?.status === 'waiting' && (exchange.reply === null ? <Dots key="dots" /> : <Bubble key="reply" from="popote" segments={exchange.reply} />)}
      {/* Endormie, Popote ne parle pas de panne : « Réessayer » buterait sur sa limite. */}
      {exchange?.status === 'failed' && !resting && (
        <Bubble key="failed" from="popote">
          <StrongPhrase phrase={words.failed} />
          <Button
            size="petit"
            variant="blanc"
            className="mt-2.5 block"
            onClick={() => {
              retry()
              focusField?.()
            }}
          >
            {words.retry}
          </Button>
        </Bubble>
      )}
      {action !== null && <ReplyAction key="action" action={action} onGo={onGo} />}
      {exchange === null && answered !== null && answered.threadId === thread?.id && <NotThat key={answered.turnId} turn={answered} />}
      {resting && <RestingBubble key="resting" back={back} />}
      {end !== undefined && <div ref={end} />}
    </div>
  )
}

/**
 * La clé de chaque message : son heure, qui parle, ce qu'il dit et son bloc, puis son rang parmi ses pareils. Le fil relu n'en garde
 * que les derniers : celui qui entre fait sortir le premier, et une clé par rang changerait le nœud de chacun (le bloc qui a le focus
 * serait démonté, le focus perdu). Un message qui reste garde ses nœuds, et le `log` ne le réannonce pas.
 */
function messageKeys(messages: ThreadMessage[]): string[] {
  const seen = new Map<string, number>()
  return messages.map(({ at, role, segments, block_ref }) => {
    const identity = JSON.stringify([at, role, segments, block_ref])
    const rank = seen.get(identity) ?? 0
    seen.set(identity, rank + 1)
    return `${identity}#${rank}`
  })
}

/**
 * Le message du repos. Popote qui s'endort pendant qu'on lui écrit désactive le champ sous le focus : le message le prend, pour que
 * le lecteur d'écran le dise et que le clavier reste au fil. Avant que l'écran soit repeint, le champ désactivé a encore le focus.
 */
function RestingBubble({ back }: { back: Back | null }) {
  const message = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (document.activeElement?.matches(':disabled') === true) message.current?.focus()
  }, [])
  return (
    <Bubble from="popote">
      <p ref={message} tabIndex={-1}>
        <StrongPhrase phrase={back?.tomorrow === true ? words.resting.tomorrow : words.resting.later} />
      </p>
    </Bubble>
  )
}

/**
 * Le bouton de la dernière réponse (spec § 6) : « M'y emmener » vers l'écran qu'elle nomme (et la feuille se ferme) ; ou la question
 * qu'elle pose, avec ses choix. Un écran hors de la liste fermée n'a pas de bouton.
 */
function ReplyAction({ action, onGo }: { action: NonNullable<ThreadMessage['action']>; onGo?: () => void }) {
  const navigate = useNavigate()
  const origin = screenCode(useRouterState({ select: (state) => state.matches.at(-1)?.fullPath ?? '/' }))
  const choices = action.type === 'go' ? [action] : action.choices
  const buttons = choices.flatMap((choice, index) => {
    const href = destinationOf(choice, origin)
    if (href === null) return []
    const go = () => {
      onGo?.()
      void navigate({ href })
    }
    return (
      // oxlint-disable-next-line react/no-array-index-key -- les choix d'une réponse ne bougent pas
      <Button key={index} size="petit" variant="blanc" onClick={go}>
        {action.type === 'go' ? words.go : choice.title}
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

/**
 * Le champ de la demande, vidé une fois la demande partie. `children` se pose à côté du champ (le micro de la colonne).
 */
export function RequestForm({
  ref,
  disabled,
  onSend,
  className,
  children,
}: {
  ref?: Ref<HTMLInputElement>
  disabled: boolean
  onSend: (text: string) => boolean
  className?: string
  children?: ReactNode
}) {
  const [text, setText] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    if (onSend(text)) setText('')
  }
  return (
    <form onSubmit={submit} className={className}>
      <div className="champ min-w-0 flex-auto">
        <input
          ref={ref}
          type="text"
          aria-label={words.request}
          placeholder={words.placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_LENGTH}
          autoComplete="off"
          enterKeyHint="send"
          disabled={disabled}
        />
      </div>
      {children}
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
      {segments && <Segments segments={segments} />}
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
 * Ce que la marmite annonce : qu'elle cherche (le `log` dira la réponse), et le repos jusqu'à demain ou jusqu'à l'heure du jour par
 * sa propre phrase, jamais par celle du réveil. Un retour plus lointain n'a pas de phrase dans la spec : la marmite se tait, le titre
 * le dit. Une phrase vide garde la région, pour que la suivante soit annoncée.
 */
function announcement(resting: boolean, back: Back | null, thinking: boolean): string {
  if (resting) return back === null ? '' : words.resting.announce(back.time, back.tomorrow)
  return thinking ? annonces.reflexion : ''
}
