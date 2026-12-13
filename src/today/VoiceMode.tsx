import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { ErreurApi, TropDeDemandes } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import { transcribe, voiceAssistantLimitOptions, voiceTodayThreadOptions, type AssistantLimit } from '../api/ressources/assistant'
import { StrongPhrase } from '../budget/StrongPhrase'
import { useReveilGere } from '../etats/reveil'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'
import { Badge } from '../ui/Badge'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Croix, Micro } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { backTomorrowAt, blockOf } from './assistant-view'
import { Bubble } from './PopoteSheet'
import { RecapBlock } from './RecapBlock'
import { useConversation, type Conversation } from './usePopote'
import { createListener } from './voice/listening'
import { openMicrophone, type Microphone } from './voice/microphone'
import { encodeWav } from './voice/wav'

const words = texts.voice

/** Où en est le mode vocal ; `turn` : le texte compris est parti comme un tour de la conversation, qui dit la suite. */
type Stage =
  | { kind: 'listening' | 'paused' | 'refused' | 'unheard' | 'resting' | 'turn' }
  | { kind: 'transcribing' | 'transcriptionFailed'; audio: Blob; key: CleIdempotence }

/** Ce que l'écran montre : un titre, ou une phrase de Popote, et le bouton qui va avec. */
interface Shown {
  title: string | null
  message: Phrase | null
  pot: EtatMarmite
  action: 'write' | 'retry' | null
}

/**
 * Le mode vocal (spec § 7) : plein écran, il écoute dès l'ouverture. Une phrase dite (la voix, puis 1,5 s de silence) coupe le micro
 * et part à la dictée (P8) ; le texte compris s'écrit dans la bulle jaune et part comme un tour de la conversation de la coque, que
 * la feuille de Popote retrouve. Rien n'est noté sans « Valider ». 8 s de silence, le micro rouge ou l'appli en arrière-plan mettent
 * l'écoute en pause. Ses requêtes disent elles-mêmes le réveil de l'API (« Je me réveille… ») : l'écran de réveil ne les recouvre pas.
 * Le son ne vit qu'en mémoire, le temps de sa dictée.
 *
 * Monté à l'ouverture, démonté à la fermeture (`onClose`, la croix ou Échap) : elle coupe le micro et la dictée en cours ; un tour
 * parti continue, comme la feuille fermée. `onWrite` ferme le mode vocal pour la feuille de Popote.
 */
export function VoiceMode({ onClose, onWrite }: { onClose: () => void; onWrite: () => void }) {
  const queryClient = useQueryClient()
  const conversation = useConversation()
  const { data: limit } = useQuery(voiceAssistantLimitOptions)
  const { data: thread = null } = useQuery(voiceTodayThreadOptions)
  const waking = useReveilGere()
  const nameId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const microphoneButton = useRef<HTMLButtonElement>(null)
  const [stage, setStage] = useState<Stage>({ kind: 'listening' })
  const [said, setSaid] = useState<string | null>(null)
  const microphone = useRef<Microphone | null>(null)
  // Chaque ouverture du micro a son numéro : un micro ouvert après une pause, ou après la fermeture, se referme aussitôt.
  const opening = useRef(0)
  const dictation = useRef<AbortController | null>(null)
  const resting = stage.kind === 'resting' || limit?.mode === 'rest'
  const busy = stage.kind === 'transcribing' || (stage.kind === 'turn' && conversation.exchange?.status === 'waiting')

  function stopListening() {
    opening.current += 1
    microphone.current?.close()
    microphone.current = null
  }

  /** Ouvre le micro ; l'écran dit déjà qu'il écoute. */
  function listen() {
    const attempt = ++opening.current
    let listener: ReturnType<typeof createListener> | null = null
    openMicrophone((samples) => {
      if (listener === null || attempt !== opening.current) return
      const heard = listener.hear(samples)
      if (heard === 'listening') return
      const sampleRate = microphone.current?.sampleRate ?? 0
      const sentence = heard === 'sentence' ? listener.take() : null
      stopListening()
      if (sentence === null) setStage({ kind: 'paused' })
      else void dictate(encodeWav(sentence, sampleRate), nouvelleCle())
    }).then(
      (opened) => {
        if (attempt !== opening.current) return opened.close()
        microphone.current = opened
        listener = createListener(opened.sampleRate)
      },
      () => {
        if (attempt === opening.current) setStage({ kind: 'refused' })
      },
    )
  }

  async function dictate(audio: Blob, key: CleIdempotence) {
    setStage({ kind: 'transcribing', audio, key })
    const controller = new AbortController()
    dictation.current = controller
    try {
      const text = (await transcribe(audio, key, controller.signal)).trim()
      if (controller.signal.aborted) return
      if (text === '') return setStage({ kind: 'paused' })
      // Popote répond déjà à la feuille : la dictée se rejoue (même clé, sans la refaire) au « Réessayer ».
      if (!conversation.send(text, { asker: 'voice' })) return setStage({ kind: 'transcriptionFailed', audio, key })
      setSaid(text)
      setStage({ kind: 'turn' })
    } catch (error) {
      if (controller.signal.aborted) return
      setStage(dictationFailure(error, audio, key))
    }
  }

  function dictationFailure(error: unknown, audio: Blob, key: CleIdempotence): Stage {
    const code = error instanceof ErreurApi ? error.code : undefined
    if (code === 'dictee_indisponible') return { kind: 'unheard' }
    if (code === 'audio_illisible') return { kind: 'paused' }
    if (code === 'popote_au_repos' || (error instanceof TropDeDemandes && code === 'limite_assistant')) {
      void queryClient.invalidateQueries({ queryKey: voiceAssistantLimitOptions.queryKey })
      return { kind: 'resting' }
    }
    return { kind: 'transcriptionFailed', audio, key }
  }

  function toggle() {
    if (resting || busy) return
    if (stage.kind === 'listening') {
      stopListening()
      setStage({ kind: 'paused' })
    } else {
      setStage({ kind: 'listening' })
      listen()
    }
  }

  function retry() {
    if (stage.kind === 'transcriptionFailed') void dictate(stage.audio, stage.key)
    else conversation.retry({ asker: 'voice' })
  }

  const opened = useEffectEvent(() => {
    if (dialog.current?.open === false) dialog.current.showModal()
    // `showModal()` donnerait le focus à la croix : il va au micro, le geste de cet écran.
    microphoneButton.current?.focus()
    listen()
  })
  useEffect(() => {
    opened()
    return () => {
      stopListening()
      dictation.current?.abort()
    }
  }, [])

  // Hors de l'écran (arrière-plan, écran verrouillé), le micro se coupe : au retour, l'écran est en pause.
  const hidden = useEffectEvent(() => {
    if (document.visibilityState !== 'hidden' || stage.kind !== 'listening') return
    stopListening()
    setStage({ kind: 'paused' })
  })
  useEffect(() => {
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [])

  // Popote au repos (sa limite, lue à l'ouverture ou après un tour) : le micro se coupe et ne se rouvre pas.
  useEffect(() => {
    if (resting) stopListening()
  }, [resting])

  const shown = show(stage, conversation.exchange, resting, waking, limit)
  const last = stage.kind === 'turn' && conversation.exchange === null ? (thread?.messages.at(-1) ?? null) : null
  const reply = conversation.exchange?.status === 'waiting' ? conversation.exchange.reply : last?.role === 'assistant' ? last.segments : null
  const block = thread !== null && last !== null ? blockOf(thread, last.block_ref) : null
  const listening = stage.kind === 'listening' && !resting

  return (
    <dialog
      ref={dialog}
      aria-labelledby={nameId}
      onClose={onClose}
      className="m-0 size-full max-h-none max-w-none border-0 bg-ciel p-0 text-encre backdrop:bg-ciel"
    >
      <div className="mx-auto flex h-full max-w-140 flex-col items-center gap-5 px-5 pt-[calc(--spacing(5)+env(safe-area-inset-top))] pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]">
        <div className="flex w-full items-center justify-between">
          <Badge id={nameId}>{words.name}</Badge>
          <button
            type="button"
            aria-label={words.close}
            onClick={() => dialog.current?.close()}
            className="grid size-11 cursor-pointer place-items-center rounded-petit border-0 bg-transparent p-0 text-encre focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-encre"
          >
            <Croix className="size-6.5" />
          </button>
        </div>
        <Pot etat={shown.pot} className="size-44 shrink-0" />
        <output className="block w-full max-w-sm">
          <Block className="px-6 py-4 text-center">
            {shown.title !== null && <h2 className="titre text-titre-s">{shown.title}</h2>}
            {shown.message !== null && (
              <p className={shown.title === null ? undefined : 'mt-2'}>
                <StrongPhrase phrase={shown.message} />
              </p>
            )}
          </Block>
        </output>
        {shown.action === 'write' && (
          <Button size="petit" variant="blanc" onClick={onWrite}>
            {words.write}
          </Button>
        )}
        {shown.action === 'retry' && (
          <Button size="petit" variant="blanc" onClick={retry}>
            {texts.popote.retry}
          </Button>
        )}
        <div role="log" className="flex min-h-0 w-full max-w-sm flex-1 flex-col gap-2.5 overflow-y-auto">
          {stage.kind === 'turn' && said !== null && <Bubble from="person" segments={[{ t: 'txt', v: said }]} />}
          {reply !== null && reply.length > 0 && <Bubble from="popote" segments={reply} />}
          {thread !== null && block !== null && (
            <Bubble from="popote">
              <RecapBlock threadId={thread.id} block={block} />
            </Bubble>
          )}
        </div>
        <button
          ref={microphoneButton}
          type="button"
          aria-pressed={listening}
          aria-disabled={resting || busy}
          onClick={toggle}
          // Le micro garde son nom et son focus pendant la dictée (`aria-disabled`, pas `disabled`) : l'attente ne le déplace pas.
          className="grid size-20 shrink-0 cursor-pointer place-items-center rounded-pastille border-[length:var(--trait)] border-encre bg-tomate p-0 text-papier shadow-dur aria-disabled:cursor-default aria-disabled:opacity-60 focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre"
        >
          <span className="sr-seul">{words.microphone}</span>
          <Micro className="size-9" />
        </button>
      </div>
    </dialog>
  )
}

function show(stage: Stage, exchange: Conversation['exchange'], resting: boolean, waking: boolean, limit: AssistantLimit | undefined): Shown {
  const tomorrow = limit !== undefined && backTomorrowAt(limit) !== null
  const asleep: Shown = { title: texts.popote.resting.title, message: tomorrow ? texts.popote.resting.tomorrow : texts.popote.resting.later, pot: 'sommeil', action: null }
  if (resting) return asleep
  const noting: Shown = { title: waking ? words.waking : words.noting, message: null, pot: waking ? 'sommeil' : 'reflexion', action: null }
  const failed: Shown = { title: null, message: texts.popote.failed, pot: 'inquiet', action: 'retry' }
  switch (stage.kind) {
    case 'listening':
      return { title: words.listening, message: null, pot: 'ecoute', action: null }
    case 'paused':
      return { title: words.paused, message: null, pot: 'repos', action: null }
    case 'refused':
      return { title: null, message: words.refused, pot: 'inquiet', action: 'write' }
    case 'unheard':
      return { title: null, message: words.unheard, pot: 'inquiet', action: 'write' }
    case 'resting':
      return asleep
    case 'transcribing':
      return noting
    case 'transcriptionFailed':
      return failed
    case 'turn':
      if (exchange?.status === 'failed') return failed
      if (exchange?.status === 'waiting' && exchange.reply === null) return noting
      return { title: words.answering, message: null, pot: 'parole', action: null }
  }
}
