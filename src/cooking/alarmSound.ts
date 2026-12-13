declare global {
  interface Navigator {
    /** La session audio de la page (Safari 17 et plus), absente des types du DOM : `playback` sonne même en mode silencieux. */
    readonly audioSession?: { type: string }
  }
}

/** Trois bips de 880 Hz, un toutes les 0,3 s : assez fort et court pour se répéter chaque minute (§ 11.3). */
const BEEPS_S = [0, 0.3, 0.6]
const BEEP_S = 0.22
const PITCH_HZ = 880
const VIBRATION_MS = [400, 200, 400]

// Un seul contexte pour la page : débloqué par un appui sur un écran (« C'est parti ! »), il sert sur le suivant (la cuisine).
let context: AudioContext | null = null

/**
 * Débloque le son de l'alarme, à appeler pendant un appui : un navigateur ne laisse sonner une page qu'après un geste de la personne
 * (§ 19). Sur iPhone, la session audio passe en lecture, pour sonner même en mode silencieux.
 */
export function unlockAlarmSound() {
  if (navigator.audioSession !== undefined) navigator.audioSession.type = 'playback'
  if (typeof AudioContext === 'undefined') return
  context ??= new AudioContext()
  if (context.state !== 'running') void context.resume().catch(() => undefined)
}

/**
 * Fait sonner l'alarme une fois, et vibrer là où l'appareil le permet (la vibration est un plus, jamais le seul signal). Sans appui
 * auparavant, ou le son coupé par le téléphone (un appel), rien ne joue : des bips programmés sur un contexte suspendu partiraient à sa
 * reprise, en retard. L'alarme visuelle reste la référence.
 */
export function ringAlarm() {
  if ('vibrate' in navigator) navigator.vibrate(VIBRATION_MS)
  if (context === null || context.state !== 'running') return
  const start = context.currentTime
  for (const offset of BEEPS_S) {
    const oscillator = context.createOscillator()
    const volume = context.createGain()
    oscillator.frequency.value = PITCH_HZ
    volume.gain.setValueAtTime(0.4, start + offset)
    volume.gain.exponentialRampToValueAtTime(0.001, start + offset + BEEP_S)
    oscillator.connect(volume).connect(context.destination)
    oscillator.start(start + offset)
    oscillator.stop(start + offset + BEEP_S)
  }
}
