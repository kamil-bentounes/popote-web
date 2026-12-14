import { useEffect, useRef, useState } from 'react'
import { finalTranscripts, frenchRecognition, recognitionOfDevice, troubleOf, type ListeningTrouble, type Recognition } from './speechRecognition'

/** Ce que l'écoute d'un appui a donné : la phrase entendue, rien, le micro refusé, ou une écoute qui n'a pas marché. */
export type Heard = { kind: 'said'; transcript: string } | { kind: 'silence' | ListeningTrouble }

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
    const recognition = frenchRecognition(Recognition, false)
    const transcripts: string[] = []
    let failure: Heard | null = null
    recognition.onresult = (event) => {
      transcripts.push(...finalTranscripts(event))
    }
    recognition.onerror = (event) => {
      failure = { kind: event.error === 'no-speech' ? 'silence' : troubleOf(event.error) }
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
