// Tourne dans le fil audio (AudioWorkletGlobalScope), que la bibliothèque DOM ne décrit pas : on en déclare le peu qu'on utilise.
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  abstract process(inputs: Float32Array[][]): boolean
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

// Le fil audio rend 128 échantillons à la fois : on les envoie par paquets, pour ne pas réveiller le fil principal 375 fois par seconde.
const BATCH = 2048

class CaptureProcessor extends AudioWorkletProcessor {
  private batch = new Float32Array(BATCH)
  private filled = 0

  process(inputs: Float32Array[][]): boolean {
    const samples = inputs[0]?.[0]
    if (samples === undefined) return true
    let read = 0
    while (read < samples.length) {
      const taken = Math.min(samples.length - read, BATCH - this.filled)
      this.batch.set(samples.subarray(read, read + taken), this.filled)
      this.filled += taken
      read += taken
      if (this.filled === BATCH) {
        this.port.postMessage(this.batch, [this.batch.buffer])
        this.batch = new Float32Array(BATCH)
        this.filled = 0
      }
    }
    return true
  }
}

registerProcessor('capture', CaptureProcessor)
