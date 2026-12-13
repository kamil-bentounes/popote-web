import { useEffect, useRef, useState } from 'react'

/** Ce que l'écoute d'un appui a donné : la phrase entendue, rien, le micro refusé, ou une écoute qui n'a pas marché. */
export type Heard = { kind: 'said'; transcript: string } | { kind: 'silence' | 'refused' | 'failed' }

/** Le peu de la reconnaissance de la parole (Web Speech) dont l'écoute a besoin : TypeScript ne la décrit pas encore. */
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: SpeechRecognitionEvent) => void) | null
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type RecognitionConstructor = new () => Recognition

function recognitionOfDevice(): RecognitionConstructor | undefined {
  const speech = globalThis as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
  return speech.SpeechRecognition ?? speech.webkitSpeechRecognition
}

const REFUSED: ReadonlySet<string> = new Set(['not-allowed', 'service-not-allowed'])

/**
 * « Maintenir pour parler » (spec du monde Cuisiner, § 11.5) : le micro n'écoute que de `press` à `release`, en français, et l'écoute se
 * ferme d'elle-même après une phrase ; `onHeard` reçoit ce qu'elle a donné, une fois par appui. Un appui pendant une écoute ne la relance
 * pas. Quitter l'écran ou passer à une autre appli la coupe : ce qu'elle entend ensuite n'arrive nulle part. Sans reconnaissance sur
 * l'appareil, `supported` est faux et `press` ne fait rien.
 */
export function useHoldToTalk(onHeard: (heard: Heard) => void) {
  const [Recognition] = useState(recognitionOfDevice)
  const [listening, setListening] = useState(false)
  const current = useRef<Recognition | null>(null)
  const heard = useRef(onHeard)
  useEffect(() => {
    heard.current = onHeard
  })

  useEffect(() => {
    const abort = () => {
      const recognition = current.current
      if (recognition === null) return
      current.current = null
      recognition.onresult = recognition.onerror = recognition.onend = null
      recognition.abort()
      setListening(false)
    }
    const abortWhenHidden = () => {
      if (document.visibilityState === 'hidden') abort()
    }
    document.addEventListener('visibilitychange', abortWhenHidden)
    return () => {
      document.removeEventListener('visibilitychange', abortWhenHidden)
      abort()
    }
  }, [])

  const press = () => {
    if (Recognition === undefined || current.current !== null) return
    const recognition = new Recognition()
    recognition.lang = 'fr-FR'
    recognition.continuous = false
    recognition.interimResults = false
    const transcripts: string[] = []
    let failure: Heard | null = null
    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (result?.isFinal === true && result[0] !== undefined) transcripts.push(result[0].transcript)
      }
    }
    recognition.onerror = (event) => {
      failure = { kind: REFUSED.has(event.error) ? 'refused' : event.error === 'no-speech' ? 'silence' : 'failed' }
    }
    recognition.onend = () => {
      current.current = null
      setListening(false)
      const transcript = transcripts.join(' ').trim()
      heard.current(failure ?? (transcript === '' ? { kind: 'silence' } : { kind: 'said', transcript }))
    }
    current.current = recognition
    setListening(true)
    try {
      recognition.start()
    } catch {
      current.current = null
      setListening(false)
      heard.current({ kind: 'failed' })
    }
  }

  return { supported: Recognition !== undefined, listening, press, release: () => current.current?.stop() }
}
