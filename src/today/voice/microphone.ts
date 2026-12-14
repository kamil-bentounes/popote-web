import captureUrl from './capture.worklet.ts?worker&url'

/** Le micro ouvert : ses échantillons arrivent à `onSamples`, à `sampleRate` ; `close` coupe le micro (son voyant s'éteint). */
export interface Microphone {
  sampleRate: number
  close: () => void
}

/** Ouvre le micro, ou échoue (refusé, absent, navigateur sans `AudioWorklet`) : le mode vocal propose alors d'écrire. */
export type OpenMicrophone = (onSamples: (samples: Float32Array) => void) => Promise<Microphone>

export const openMicrophone: OpenMicrophone = async (onSamples) => {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  })
  const context = new AudioContext()
  const close = () => {
    for (const track of stream.getTracks()) track.stop()
    void context.close()
  }
  try {
    await context.audioWorklet.addModule(captureUrl)
    const capture = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 0 })
    capture.port.onmessage = (event: MessageEvent<Float32Array>) => onSamples(event.data)
    context.createMediaStreamSource(stream).connect(capture)
    // Ouvert hors d'un geste (reprise après une réponse), le contexte peut naître suspendu.
    await context.resume()
    return { sampleRate: context.sampleRate, close }
  } catch (error) {
    close()
    throw error
  }
}
