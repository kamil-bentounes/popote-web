import { useEffect, useRef, useState } from 'react'
import {
  finalTranscripts,
  frenchRecognition,
  recognitionOfDevice,
  troubleOf,
  type ListeningTrouble,
  type Recognition,
  type RecognitionConstructor,
} from './speechRecognition'

// Une écoute qui finit aussitôt, sans rien entendre, n'écoute pas : relancée sans fin, elle tournerait à vide.
const QUICK_END_MS = 1_000
const QUICK_ENDS_BEFORE_GIVING_UP = 3

/**
 * Mains libres (spec du monde Cuisiner, § 11.5) : tant que `on` et que l'écran est au premier plan, le micro écoute en continu, en
 * français, et `onPhrase` reçoit chaque phrase finie. Pas de coupure après un silence : le navigateur qui s'arrête de lui-même (après
 * chaque phrase sur Android, après un long silence ailleurs) est relancé. Passer à une autre appli coupe le micro, qui se rouvre au retour ;
 * quitter l'écran, ou éteindre `on`, le coupe : ce qu'il entend ensuite n'arrive nulle part. Un micro refusé, ou une écoute qui ne marche
 * pas (ou qui finit aussitôt, plusieurs fois de suite), s'arrête jusqu'au prochain allumage, et `onStopped` le dit.
 */
export function useHandsFree(on: boolean, onPhrase: (transcript: string) => void, onStopped: (trouble: ListeningTrouble) => void) {
  const [listening, setListening] = useState(false)
  const callbacks = useRef({ onPhrase, onStopped })
  useEffect(() => {
    callbacks.current = { onPhrase, onStopped }
  })

  useEffect(() => {
    const Recognition = recognitionOfDevice()
    if (!on || Recognition === undefined) return
    return keepListening(Recognition, {
      onPhrase: (transcript) => callbacks.current.onPhrase(transcript),
      onListening: setListening,
      onStopped: (trouble) => callbacks.current.onStopped(trouble),
    })
  }, [on])

  return { listening }
}

interface ListeningEvents {
  onPhrase: (transcript: string) => void
  onListening: (listening: boolean) => void
  onStopped: (trouble: ListeningTrouble) => void
}

/** L'écoute continue, relancée à chaque fin et suspendue appli cachée ; la fonction rendue la coupe pour de bon. */
function keepListening(Recognition: RecognitionConstructor, { onPhrase, onListening, onStopped }: ListeningEvents): () => void {
  let current: Recognition | null = null
  let gaveUp = false
  let quickEnds = 0

  const giveUp = (trouble: ListeningTrouble) => {
    current = null
    gaveUp = true
    onListening(false)
    onStopped(trouble)
  }
  const listen = () => {
    if (gaveUp || current !== null || document.visibilityState === 'hidden') return
    const recognition = frenchRecognition(Recognition, true)
    let trouble: ListeningTrouble | null = null
    let heard = false
    const startedAt = performance.now()
    recognition.onresult = (event) => {
      for (const transcript of finalTranscripts(event)) {
        heard = true
        onPhrase(transcript)
      }
    }
    recognition.onerror = ({ error }) => {
      if (error !== 'no-speech') trouble = troubleOf(error)
    }
    recognition.onend = () => {
      current = null
      quickEnds = !heard && performance.now() - startedAt < QUICK_END_MS ? quickEnds + 1 : 0
      if (trouble === null && quickEnds >= QUICK_ENDS_BEFORE_GIVING_UP) trouble = 'failed'
      if (trouble === null) listen()
      else giveUp(trouble)
    }
    current = recognition
    try {
      recognition.start()
      onListening(true)
    } catch {
      giveUp('failed')
    }
  }
  const cut = () => {
    if (current === null) return
    current.onresult = current.onerror = current.onend = null
    current.abort()
    current = null
    onListening(false)
  }
  const followVisibility = () => {
    if (document.visibilityState === 'hidden') cut()
    else listen()
  }

  listen()
  document.addEventListener('visibilitychange', followVisibility)
  return () => {
    document.removeEventListener('visibilitychange', followVisibility)
    cut()
  }
}
