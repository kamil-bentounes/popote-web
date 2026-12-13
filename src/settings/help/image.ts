// L'image qu'une personne joint à un signalement (spec « Foyer et réglages », § 10.1) : une seule, JPEG ou PNG, 2 Mio au plus, refusée
// avant l'envoi. Le type est lu dans les premiers octets, jamais dans le nom ni dans le type que le navigateur en devine ; c'est lui que
// l'envoi annonce. Le serveur revérifie tout, et décide seul de ce qu'il garde.

export const IMAGE_MAX_BYTES = 2 * 1024 * 1024

export type ImageType = 'image/jpeg' | 'image/png'

const SIGNATURES: readonly { type: ImageType; bytes: readonly number[] }[] = [
  { type: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
]

export type ImageCheck = { ok: true; type: ImageType } | { ok: false; reason: 'count' | 'type' | 'size' }

export async function checkImage(files: readonly File[]): Promise<ImageCheck> {
  const [file] = files
  if (file === undefined || files.length > 1) return { ok: false, reason: 'count' }
  if (file.size > IMAGE_MAX_BYTES) return { ok: false, reason: 'size' }
  const start = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const signature = SIGNATURES.find(({ bytes }) => bytes.every((byte, index) => start[index] === byte))
  return signature === undefined ? { ok: false, reason: 'type' } : { ok: true, type: signature.type }
}
