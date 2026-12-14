import { readPlatform } from '../push/platform'

/** Le peu de la reconnaissance de la parole (Web Speech) dont l'écoute a besoin : TypeScript ne la décrit pas encore. */
export interface Recognition {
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
export type RecognitionConstructor = new () => Recognition

export function recognitionOfDevice(): RecognitionConstructor | undefined {
  const speech = globalThis as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
  return speech.SpeechRecognition ?? speech.webkitSpeechRecognition
}

/** Une écoute en français, qui ne rend que des phrases finies. */
export function frenchRecognition(Recognition: RecognitionConstructor, continuous: boolean): Recognition {
  const recognition = new Recognition()
  recognition.lang = 'fr-FR'
  recognition.continuous = continuous
  recognition.interimResults = false
  return recognition
}

/** Les phrases finies que l'événement apporte : une écoute garde ses résultats, `resultIndex` dit le premier nouveau. */
export function finalTranscripts(event: SpeechRecognitionEvent): string[] {
  const transcripts: string[] = []
  for (let index = event.resultIndex; index < event.results.length; index += 1) {
    const result = event.results[index]
    if (result?.isFinal === true && result[0] !== undefined) transcripts.push(result[0].transcript)
  }
  return transcripts
}

const REFUSED: ReadonlySet<string> = new Set(['not-allowed', 'service-not-allowed'])

/** Le micro refusé, par la personne ou par le navigateur, ou une écoute qui n'a pas marché. */
export type ListeningTrouble = 'refused' | 'failed'

export const troubleOf = (error: string): ListeningTrouble => (REFUSED.has(error) ? 'refused' : 'failed')

/**
 * Mains libres n'est montré que là où l'essai du socle a réussi (spec du monde Cuisiner, § 11.5, K-C6) : l'écoute continue y est relancée
 * avec des trous sur un téléphone Android, et devient muette sur un iPhone ou un iPad après un son de l'appli. Il reste les autres
 * appareils, l'ordinateur posé dans la cuisine d'abord.
 */
export function canListenHandsFree(): boolean {
  return recognitionOfDevice() !== undefined && !readPlatform().ios && !/\bAndroid\b/.test(navigator.userAgent)
}
