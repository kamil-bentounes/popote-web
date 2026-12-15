import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { ErreurApi, TropDeDemandes } from '../api/erreurs'
import { nouvelleCle, type CleIdempotence } from '../api/idempotence'
import {
  transcribe,
  voiceAssistantLimitOptions,
  voiceTodayThreadOptions,
  type LimitReading,
  type Segment,
  type Thread,
  type ThreadMessage,
} from '../api/ressources/assistant'
import { voicePreferencesOptions } from '../api/ressources/preferences'
import { todayOptions } from '../api/ressources/today'
import { StrongPhrase } from '../budget/StrongPhrase'
import { useReveilGere } from '../etats/reveil'
import { hasDeviceVoice, sayWithDeviceVoice, silenceDeviceVoice } from '../settings/popote/deviceVoice'
import type { Phrase } from '../textes/budget'
import { today as texts } from '../textes/today'
import { Badge } from '../ui/Badge'
import { Block } from '../ui/Block'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import type { EtatMarmite } from '../ui/etatsMarmite'
import { Croix, Micro } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { backOf, blockOf } from './assistant-view'
import { NotThat } from './NotThat'
import { Bubble } from './PopoteSheet'
import { awaitsValidation } from './recap'
import { RecapBlock, type RecapHandle } from './RecapBlock'
import { useConversation, type Conversation } from './usePopote'
import { createListener, END_OF_SENTENCE_MS } from './voice/listening'
import { openMicrophone, type Microphone } from './voice/microphone'
import { heardAnswer, spokenText, type Answer } from './voice/replies'
import { encodeWav } from './voice/wav'

const words = texts.voice

/** Popote a fini sa question (« Je valide ? ») : seule une réponse dite dans ce délai peut valider (spec § 7). */
const CONFIRM_MS = 10_000

/**
 * Où en est le mode vocal ; `turn` : le texte compris est parti comme un tour de la conversation, qui dit la suite ; `answer` : la
 * phrase dictée a été dite dans le délai d'une réponse à « Je valide ? ».
 */
type Stage =
  | { kind: 'listening' | 'paused' | 'refused' | 'unheard' | 'resting' | 'turn' | 'validating' | 'noted' }
  | { kind: 'transcribing' | 'transcriptionFailed'; audio: Blob; key: CleIdempotence; answer: boolean }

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
 * la feuille de Popote retrouve. 8 s de silence, le micro rouge ou l'appli en arrière-plan mettent l'écoute en pause. Ses requêtes
 * disent elles-mêmes le réveil de l'API (« Je me réveille… ») : l'écran de réveil ne les recouvre pas. Le son ne vit qu'en mémoire,
 * le temps de sa dictée.
 *
 * Rien n'est noté sans « Valider », au toucher, ou à la voix : Popote dit sa réponse micro coupé (si « Popote parle », et jamais un
 * montant d'argent), puis rouvre l'écoute ; si sa réponse attend une validation, seul « oui », « valide » ou « c'est bon », dit dans
 * les 10 s, valide ; « non » ou « change » rouvre l'écoute pour corriger ; toute autre phrase part comme un message. Le micro rouge
 * la fait taire. Une fois noté : « C'est noté ! », des confettis, et la journée, dite et écrite.
 *
 * Monté à l'ouverture, démonté à la fermeture (`onClose`, la croix ou Échap) : elle coupe le micro, la voix et la dictée en cours ;
 * un tour parti continue, comme la feuille fermée. `onWrite` ferme le mode vocal pour la feuille de Popote.
 */
export function VoiceMode({ onClose, onWrite }: { onClose: () => void; onWrite: () => void }) {
  const queryClient = useQueryClient()
  const conversation = useConversation()
  const { data: limit } = useQuery(voiceAssistantLimitOptions)
  const { data: thread = null } = useQuery(voiceTodayThreadOptions)
  const { data: preferences } = useQuery(voicePreferencesOptions)
  const waking = useReveilGere()
  const nameId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const pot = useRef<HTMLDivElement>(null)
  const microphoneButton = useRef<HTMLButtonElement>(null)
  const recap = useRef<RecapHandle>(null)
  const [stage, setStage] = useState<Stage>({ kind: 'listening' })
  // Ce qui s'est dit depuis le dernier tour : la phrase, la réponse de Popote (relue du fil, avec son bloc), le « oui » ou le « non »
  // qui lui a répondu, et la journée une fois noté.
  const [said, setSaid] = useState<string | null>(null)
  const [popoteReply, setPopoteReply] = useState<ThreadMessage | null>(null)
  const [answered, setAnswered] = useState<string | null>(null)
  const [day, setDay] = useState<Segment[] | null>(null)
  const [speaking, setSpeaking] = useState(false)
  const [confetti, setConfetti] = useState({ count: 0, origin: { x: 0, y: 0 } })
  const microphone = useRef<Microphone | null>(null)
  // Chaque ouverture du micro a son numéro : un micro ouvert après une pause, ou après la fermeture, se referme aussitôt.
  const opening = useRef(0)
  // De même pour ce que Popote va dire : la faire taire (micro rouge, arrière-plan, fermeture) annule aussi la suite qui l'attendait.
  const voice = useRef(0)
  const dictation = useRef<AbortController | null>(null)
  const speaks = preferences?.person.speak_replies === true && hasDeviceVoice()
  const resting = stage.kind === 'resting' || limit?.mode === 'rest'
  // Entre la réponse et la parole de Popote, le fil se relit : le micro attend.
  const busy =
    stage.kind === 'transcribing' || stage.kind === 'validating' || (stage.kind === 'turn' && conversation.exchange?.status !== 'failed' && !speaking)

  function stopListening() {
    opening.current += 1
    microphone.current?.close()
    microphone.current = null
  }

  function hush() {
    voice.current += 1
    silenceDeviceVoice()
    setSpeaking(false)
  }

  /** Dit `text` si « Popote parle », et jamais en arrière-plan ; le micro reste coupé tant qu'elle parle. */
  async function say(text: string) {
    if (!speaks || document.visibilityState === 'hidden') return
    const speech = voice.current
    setSpeaking(true)
    await sayWithDeviceVoice(text)
    if (speech === voice.current) setSpeaking(false)
  }

  /**
   * Ouvre le micro ; l'écran dit déjà qu'il écoute. Avec `confirm`, une phrase finie dans les 10 s qui suivent l'ouverture est une
   * réponse à « Je valide ? » : sa fin, 1,5 s avant que le silence ne la coupe, doit tomber dans le délai.
   */
  function listen(confirm = false) {
    const attempt = ++opening.current
    let listener: ReturnType<typeof createListener> | null = null
    let answerBy: number | null = null
    openMicrophone((samples) => {
      if (listener === null || attempt !== opening.current) return
      const heard = listener.hear(samples)
      if (heard === 'listening') return
      const sampleRate = microphone.current?.sampleRate ?? 0
      const sentence = heard === 'sentence' ? listener.take() : null
      stopListening()
      if (sentence === null) setStage({ kind: 'paused' })
      else void dictate(encodeWav(sentence, sampleRate), nouvelleCle(), answerBy !== null && Date.now() - END_OF_SENTENCE_MS <= answerBy)
    }).then(
      (opened) => {
        if (attempt !== opening.current) return opened.close()
        microphone.current = opened
        listener = createListener(opened.sampleRate)
        if (confirm) answerBy = Date.now() + CONFIRM_MS
      },
      () => {
        if (attempt === opening.current) setStage({ kind: 'refused' })
      },
    )
  }

  /** Après la réponse de Popote, ou à sa place : l'écoute reprend, sauf au repos ou hors de l'écran. */
  function reopen(confirm: boolean) {
    if (queryClient.getQueryData(voiceAssistantLimitOptions.queryKey)?.mode === 'rest' || document.visibilityState === 'hidden') {
      setStage({ kind: 'paused' })
      return
    }
    setStage({ kind: 'listening' })
    listen(confirm)
  }

  async function dictate(audio: Blob, key: CleIdempotence, answer: boolean) {
    setStage({ kind: 'transcribing', audio, key, answer })
    const controller = new AbortController()
    dictation.current = controller
    try {
      const text = (await transcribe(audio, key, controller.signal)).trim()
      if (controller.signal.aborted) return
      if (text === '') return setStage({ kind: 'paused' })
      const heard = answer ? heardAnswer(text) : null
      if (heard !== null) return confirm(text, heard)
      // Popote répond déjà à la feuille : la dictée se rejoue (même clé, sans la refaire) au « Réessayer ».
      if (!conversation.send(text, { asker: 'voice' })) return setStage({ kind: 'transcriptionFailed', audio, key, answer })
      setSaid(text)
      setPopoteReply(null)
      setAnswered(null)
      setDay(null)
      setStage({ kind: 'turn' })
    } catch (error) {
      if (controller.signal.aborted) return
      setStage(dictationFailure(error, audio, key, answer))
    }
  }

  /** « Oui » valide le récapitulatif montré, s'il peut l'être ; sinon, comme « non », l'écoute reprend pour corriger. */
  function confirm(text: string, heard: Answer) {
    setAnswered(text)
    if (heard === 'yes' && recap.current?.validate() === true) return setStage({ kind: 'validating' })
    setStage({ kind: 'listening' })
    listen()
  }

  function dictationFailure(error: unknown, audio: Blob, key: CleIdempotence, answer: boolean): Stage {
    const code = error instanceof ErreurApi ? error.code : undefined
    // Sans modèle de dictée qui réponde, ou l'assistant en pause : réessayer rendrait le même refus.
    if (code === 'dictee_indisponible' || code === 'pas_encore_possible' || code === 'assistant_indisponible') return { kind: 'unheard' }
    if (code === 'audio_illisible') return { kind: 'paused' }
    if (code === 'popote_au_repos' || (error instanceof TropDeDemandes && code === 'limite_assistant')) {
      void queryClient.invalidateQueries({ queryKey: voiceAssistantLimitOptions.queryKey })
      return { kind: 'resting' }
    }
    return { kind: 'transcriptionFailed', audio, key, answer }
  }

  /** L'issue d'une validation, à la voix ou au toucher ; un refus se lit dans le récapitulatif, et l'écoute attend le micro. */
  async function validated(noted: boolean) {
    if (!noted) {
      setStage((current) => (current.kind === 'validating' ? { kind: 'paused' } : current))
      return
    }
    stopListening()
    hush()
    const speech = voice.current
    setStage({ kind: 'noted' })
    celebrate()
    // La validation vient de relancer la lecture de l'accueil : c'est elle qu'on attend, pas une autre.
    const today = await queryClient.fetchQuery({ ...todayOptions, staleTime: Infinity }).catch(() => null)
    if (today === null) return
    const summary = words.day(today.journey.energy.value, today.journey.protein.value)
    setDay(summary)
    if (speech === voice.current) await say(summary.map((segment) => segment.v).join(''))
  }

  function celebrate() {
    const from = pot.current?.getBoundingClientRect()
    const within = frame.current?.getBoundingClientRect()
    const origin = from && within ? { x: from.left - within.left + from.width / 2, y: from.top - within.top + from.height / 2 } : { x: 0, y: 0 }
    setConfetti(({ count }) => ({ count: count + 1, origin }))
  }

  function toggle() {
    if (resting || busy) return
    if (stage.kind === 'listening') {
      stopListening()
      setStage({ kind: 'paused' })
      return
    }
    hush()
    setStage({ kind: 'listening' })
    listen()
  }

  function retry() {
    if (stage.kind === 'transcriptionFailed') void dictate(stage.audio, stage.key, stage.answer)
    else conversation.retry({ asker: 'voice' })
    // « Réessayer » disparaît sous le focus : il revient au micro, comme à l'ouverture, plutôt qu'à la page derrière.
    microphoneButton.current?.focus()
  }

  /** Coupe le micro et la voix ; l'écoute en cours, ou celle qui allait reprendre après la réponse, passe en pause. */
  function pause() {
    stopListening()
    hush()
    if (stage.kind === 'listening' || (stage.kind === 'turn' && conversation.exchange === null)) setStage({ kind: 'paused' })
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
      hush()
      dictation.current?.abort()
    }
  }, [])

  // La réponse est arrivée : le fil relu donne son bloc ; Popote la dit, puis l'écoute reprend, en attente d'un « oui » s'il le faut.
  const replied = useEffectEvent(async (fresh: Thread | null, speech: number) => {
    const message = lastReply(fresh)
    setPopoteReply(message)
    if (speech !== voice.current) return
    if (message !== null) await say(spokenText(message.segments))
    if (speech !== voice.current) return
    const block = fresh !== null && message !== null ? blockOf(fresh, message.block_ref) : null
    reopen(block !== null && awaitsValidation(block))
  })
  useEffect(() => {
    if (stage.kind !== 'turn' || conversation.exchange !== null) return
    const speech = voice.current
    // Le tour fini vient de relancer la lecture du fil : c'est elle qu'on attend, pas une autre.
    void queryClient
      .fetchQuery({ ...voiceTodayThreadOptions, staleTime: Infinity })
      .catch(() => queryClient.getQueryData(voiceTodayThreadOptions.queryKey) ?? null)
      .then((fresh) => replied(fresh, speech))
  }, [stage.kind, conversation.exchange, queryClient])

  // Hors de l'écran (arrière-plan, écran verrouillé), le micro et la voix se coupent : au retour, l'écran est en pause.
  const hidden = useEffectEvent(() => {
    if (document.visibilityState === 'hidden') pause()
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
  // Avant que le fil relu ne la donne, la réponse est celle que le tour a posée dans le fil.
  const answer = popoteReply ?? (said !== null && conversation.exchange === null ? lastReply(thread) : null)
  const reply = conversation.exchange?.status === 'waiting' ? conversation.exchange.reply : (answer?.segments ?? null)
  const block = thread !== null && answer !== null ? blockOf(thread, answer.block_ref) : null
  const listening = stage.kind === 'listening' && !resting

  return (
    <dialog
      ref={dialog}
      aria-labelledby={nameId}
      // React fait remonter le `close` de la feuille « Ce n'est pas ça » : seul le sien ferme le mode vocal.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      // Sur PC, le mode vocal occupe la colonne de Popote (spec § 9) ; l'écran reste visible sous un voile.
      className="m-0 size-full max-h-none max-w-none border-0 bg-ciel p-0 text-encre backdrop:bg-ciel min-[900px]:ml-auto min-[900px]:w-90 min-[900px]:border-l-[length:var(--trait)] min-[900px]:border-encre min-[900px]:backdrop:bg-voile"
    >
      <div
        ref={frame}
        className="relative mx-auto flex h-full max-w-140 flex-col items-center gap-5 px-5 pt-[calc(--spacing(5)+env(safe-area-inset-top))] pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]"
      >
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
        <div ref={pot} className="shrink-0">
          <Pot etat={shown.pot} className="size-44" />
        </div>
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
          {said !== null && <Bubble from="person" segments={[{ t: 'txt', v: said }]} />}
          {reply !== null && reply.length > 0 && <Bubble from="popote" segments={reply} />}
          {thread !== null && block !== null && (
            <Bubble from="popote">
              <RecapBlock ref={recap} threadId={thread.id} block={block} asker="voice" onValidation={(noted) => void validated(noted)} />
            </Bubble>
          )}
          {/* Ce qu'on dit au micro pendant ce retour n'est pas pour lui : la feuille coupe l'écoute. */}
          {conversation.exchange === null && conversation.answered !== null && answer !== null && conversation.answered.threadId === thread?.id && (
            <NotThat key={conversation.answered.turnId} turn={conversation.answered} asker="voice" onOpen={pause} />
          )}
          {answered !== null && <Bubble from="person" segments={[{ t: 'txt', v: answered }]} />}
          {day !== null && <Bubble from="popote" segments={day} />}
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
        {/* Le jet part de la marmite : son origine se mesure dans ce cadre, le parent positionné du calque. */}
        <Confetti declencheur={confetti.count} origine={confetti.origin} />
      </div>
    </dialog>
  )
}

/** Le dernier message du fil, s'il est de Popote. */
function lastReply(thread: Thread | null): ThreadMessage | null {
  const last = thread?.messages.at(-1)
  return last?.role === 'assistant' ? last : null
}

function show(stage: Stage, exchange: Conversation['exchange'], resting: boolean, waking: boolean, limit: LimitReading | undefined): Shown {
  const tomorrow = limit !== undefined && backOf(limit)?.tomorrow === true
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
    case 'validating':
      return noting
    case 'noted':
      return { title: words.noted, message: null, pot: 'joie', action: null }
    case 'transcriptionFailed':
      return failed
    case 'turn':
      if (exchange?.status === 'failed') return failed
      if (exchange?.status === 'waiting' && exchange.reply === null) return noting
      return { title: words.answering, message: null, pot: 'parole', action: null }
  }
}
