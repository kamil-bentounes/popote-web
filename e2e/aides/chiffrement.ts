import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto'

// En-tête `aes128gcm` (RFC 8188 § 2.1) : sel, taille d'enregistrement, longueur de l'identifiant, puis l'identifiant
const SALT_LENGTH = 16
const RECORD_SIZE_OFFSET = SALT_LENGTH
const KEY_ID_LENGTH_OFFSET = RECORD_SIZE_OFFSET + 4
const KEY_ID_OFFSET = KEY_ID_LENGTH_OFFSET + 1
// En Web Push, l'identifiant est la clé publique éphémère de l'émetteur, non compressée (RFC 8291 § 4)
const PUBLIC_KEY_LENGTH = 65
const HEADER_LENGTH = KEY_ID_OFFSET + PUBLIC_KEY_LENGTH
const TAG_LENGTH = 16
const LAST_RECORD_DELIMITER = 0x02

const derive = (inputKey: Buffer, salt: Buffer, info: Buffer, length: number) =>
  Buffer.from(hkdfSync('sha256', inputKey, salt, info, length))

/** Déchiffre un message Web Push (RFC 8291) avec les clés de l'abonnement du destinataire, comme le ferait le navigateur. */
export function decrypt(body: Buffer, receiverPrivateKey: Buffer, authSecret: Buffer): Buffer {
  if (body.length < HEADER_LENGTH + TAG_LENGTH) throw new Error('Corps aes128gcm tronqué.')
  if (body[KEY_ID_LENGTH_OFFSET] !== PUBLIC_KEY_LENGTH) {
    throw new Error('L’identifiant de l’en-tête n’est pas une clé publique P-256 non compressée.')
  }
  const salt = body.subarray(0, SALT_LENGTH)
  const recordSize = body.readUInt32BE(RECORD_SIZE_OFFSET)
  const senderPublicKey = body.subarray(KEY_ID_OFFSET, HEADER_LENGTH)
  const record = body.subarray(HEADER_LENGTH)
  // Web Push n'envoie qu'un enregistrement (RFC 8291 § 4) : le nonce n'a donc pas à être combiné à un rang.
  if (record.length > recordSize) throw new Error('Plus d’un enregistrement : Web Push n’en envoie qu’un.')

  const receiver = createECDH('prime256v1')
  receiver.setPrivateKey(receiverPrivateKey)
  const sharedSecret = receiver.computeSecret(senderPublicKey)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), receiver.getPublicKey(), senderPublicKey])
  const inputKey = derive(sharedSecret, authSecret, keyInfo, 32)
  const contentKey = derive(inputKey, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16)
  const nonce = derive(inputKey, salt, Buffer.from('Content-Encoding: nonce\0'), 12)

  const decipher = createDecipheriv('aes-128-gcm', contentKey, nonce)
  decipher.setAuthTag(record.subarray(-TAG_LENGTH))
  const padded = Buffer.concat([decipher.update(record.subarray(0, -TAG_LENGTH)), decipher.final()])

  // Le bourrage : un délimiteur puis des zéros (RFC 8188 § 2)
  let end = padded.length - 1
  while (padded[end] === 0) end -= 1
  if (padded[end] !== LAST_RECORD_DELIMITER) throw new Error('Bourrage sans le délimiteur du dernier enregistrement.')
  return padded.subarray(0, end)
}
