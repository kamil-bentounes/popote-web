import { createCipheriv } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { decrypt } from './chiffrement.ts'

const bytes = (base64url: string) => Buffer.from(base64url.replace(/\s/g, ''), 'base64url')

// RFC 8291, § 5 et annexe A : des clés d'exemple publiées, sans valeur hors de ce test
const RFC = {
  body: bytes(`DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml
               mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT
               pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN`),
  receiverPrivateKey: bytes('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'), // gitleaks:allow
  authSecret: bytes('BTBZMqHH6r4Tts7J_aSIgg'), // gitleaks:allow
}

/*
 * Le message d'essai de l'API, chiffré comme elle le chiffre (`http_ece.encrypt`, clé éphémère, `aes128gcm`) pour le destinataire de
 * la RFC. Produit une fois, MESSAGE étant l'objet ci-dessous écrit en Python (`False` pour `false`), par :
 *   uv run --no-project --with http-ece python -c "import base64, json, http_ece; from cryptography.hazmat.primitives.asymmetric import ec;
 *   d = lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4)); m = json.dumps(MESSAGE, ensure_ascii=False, separators=(',', ':'));
 *   print(base64.urlsafe_b64encode(http_ece.encrypt(m.encode(), private_key=ec.generate_private_key(ec.SECP256R1()),
 *   dh=d('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'), auth_secret=d('BTBZMqHH6r4Tts7J_aSIgg'),
 *   version='aes128gcm')).decode().rstrip('='))"
 */
const MESSAGE = {
  web_push: 8030,
  notification: {
    title: 'Popote',
    body: "Notification d'essai : Popote peut te prévenir sur cet appareil.",
    navigate: 'https://notre-popote.fr/reglages/notifications',
    lang: 'fr',
    dir: 'ltr',
    silent: false,
  },
}
const FROM_THE_API = bytes(`s8zYmGwiWbIA5CNWLpWGeQAAEABBBIqK0AqE6xs3eb9yAr5EnN2kOImCgk5H58kq7Co0MNpp-uHgkLEuHHnJZWZfjU_vo5-mBKi0P8HMmmMdznS3R6bL18Rp3wU4WeRNBgXY
  ZNvze3jbX8gVXNY6oF1IM0liYtBN4fdZnCO1JfD4GWa58AwCeua3Is6lKu3ua2nYkFbg35_2s4pSW2Nerl2WtqbB6560yV_I37zZ-KTPqr75fNVSONy1WwXrENrE4G5sugIgxYKMsbkK1QDy
  gyp8LxW9pVO_QkcBBA88vnxMnY2s0E5W1muQdhPX3_Ez-WqdugSl9PvlQOWI3dU_CfajvxsSrTJ8Rq3O0H638XD-q3ZJsGR3JhJrTpycOXwLUsB9Dnyz-AM04cpmVjbm7EA-NDuiPNr_diQnGLz
  yDHHeICjoOIwEdQ`)

// La clé de contenu et le nonce que la RFC dérive pour son exemple (annexe A) : de quoi chiffrer d'autres enregistrements sous son en-tête
const RFC_CONTENT_KEY = bytes('oIhVW04MRdy2XN9CiKLxTg') // gitleaks:allow
const RFC_NONCE = bytes('4h_95klXJ5E_qnoN')
const RFC_HEADER_LENGTH = 86

const underTheRfcHeader = (padded: Buffer) => {
  const cipher = createCipheriv('aes-128-gcm', RFC_CONTENT_KEY, RFC_NONCE)
  const record = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()])
  return Buffer.concat([RFC.body.subarray(0, RFC_HEADER_LENGTH), record])
}

// Le refus de Node quand l'étiquette GCM ne correspond pas
const UNAUTHENTIC = /unable to authenticate data/

const flipped = (body: Buffer, index: number) => {
  const copy = Buffer.from(body)
  copy[index] = (copy[index] ?? 0) ^ 0x01
  return copy
}

describe('decrypt (RFC 8291, aes128gcm)', () => {
  it('rend le message de l’exemple de la RFC', () => {
    expect(decrypt(RFC.body, RFC.receiverPrivateKey, RFC.authSecret).toString('utf8')).toBe('When I grow up, I want to be a watermelon')
  })

  it('rend le message déclaratif tel que l’API le chiffre : Python chiffre, Node déchiffre', () => {
    expect(JSON.parse(decrypt(FROM_THE_API, RFC.receiverPrivateKey, RFC.authSecret).toString('utf8'))).toEqual(MESSAGE)
  })

  it('retire le bourrage : le délimiteur du dernier enregistrement et les zéros qui le suivent', () => {
    const body = underTheRfcHeader(Buffer.concat([Buffer.from('popote'), Buffer.of(0x02, 0, 0, 0)]))

    expect(decrypt(body, RFC.receiverPrivateKey, RFC.authSecret).toString('utf8')).toBe('popote')
  })

  it('refuse un enregistrement qui n’est pas le dernier (délimiteur 0x01)', () => {
    const body = underTheRfcHeader(Buffer.concat([Buffer.from('popote'), Buffer.of(0x01, 0)]))

    expect(() => decrypt(body, RFC.receiverPrivateKey, RFC.authSecret)).toThrow(/délimiteur/)
  })

  it('refuse un message en plusieurs enregistrements', () => {
    const body = Buffer.from(RFC.body)
    body.writeUInt32BE(18, 16)

    expect(() => decrypt(body, RFC.receiverPrivateKey, RFC.authSecret)).toThrow(/enregistrement/)
  })

  it.each([
    ['un octet du chiffré', RFC.body.length - 20],
    ['un octet de l’étiquette d’authentification', RFC.body.length - 1],
    ['un octet du sel de l’en-tête', 0],
  ])('refuse un corps dont %s a changé', (_case, index) => {
    expect(() => decrypt(flipped(RFC.body, index), RFC.receiverPrivateKey, RFC.authSecret)).toThrow(UNAUTHENTIC)
  })

  it('refuse un autre secret d’authentification', () => {
    expect(() => decrypt(RFC.body, RFC.receiverPrivateKey, flipped(RFC.authSecret, 0))).toThrow(UNAUTHENTIC)
  })

  it('refuse un en-tête dont l’identifiant n’est pas une clé publique P-256 non compressée', () => {
    const body = Buffer.from(RFC.body)
    body[20] = 64

    expect(() => decrypt(body, RFC.receiverPrivateKey, RFC.authSecret)).toThrow(/clé publique/)
  })

  it('refuse un corps trop court pour l’en-tête et l’étiquette', () => {
    expect(() => decrypt(RFC.body.subarray(0, RFC_HEADER_LENGTH + 15), RFC.receiverPrivateKey, RFC.authSecret)).toThrow(/tronqué/)
  })
})
