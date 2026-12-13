/*
 * La voix du système de l'appareil (Web Speech) : celle que la spec prend tant que le socle n'a pas confirmé de modèle vocal (§ 9.2,
 * hypothèse R-A1). Rien ne part de l'appareil.
 */

export function hasDeviceVoice(): boolean {
  return 'speechSynthesis' in globalThis && typeof globalThis.SpeechSynthesisUtterance === 'function'
}

/**
 * Dit `text` en français, avec une voix française de l'appareil quand il en a une ; ce qu'il disait encore est coupé. Rend la main
 * quand la phrase est dite, ou interrompue.
 */
export function sayWithDeviceVoice(text: string): Promise<void> {
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'fr-FR'
  const french = speechSynthesis.getVoices().find((voice) => voice.lang.toLowerCase().startsWith('fr'))
  if (french !== undefined) utterance.voice = french
  speechSynthesis.cancel()
  const said = new Promise<void>((resolve) => {
    utterance.onend = () => resolve()
    utterance.onerror = () => resolve()
  })
  speechSynthesis.speak(utterance)
  return said
}

/** Coupe ce que la voix de l'appareil disait. */
export function silenceDeviceVoice(): void {
  if (hasDeviceVoice()) speechSynthesis.cancel()
}
