// Une photo qu'on envoie à Popote (une page de recette : spec du monde Cuisiner, § 8.6) : réduite et ré-encodée en JPEG sur
// l'appareil, avant tout envoi. Seuls les pixels passent par le canevas : le lieu (GPS) et les autres métadonnées du fichier restent
// sur l'appareil.

const PHOTO_MAX_SIDE = 2048
/** La limite de l'API pour une photo. */
export const PHOTO_MAX_BYTES = 4 * 1024 * 1024
// Assez pour lire une page imprimée, sans approcher la limite à 2 048 px.
const JPEG_QUALITY = 0.85

/** Le navigateur ne sait pas lire ce fichier comme une image, ou ne sait pas l'encoder. */
export class PhotoUnreadable extends Error {
  override readonly name = 'PhotoUnreadable'
}

/** Même réduite, la photo dépasse la limite de l'API. */
export class PhotoTooHeavy extends Error {
  override readonly name = 'PhotoTooHeavy'
}

/** Le plus grand côté ramené à 2 048 px au plus, sans agrandir une petite photo ; l'orientation de l'appareil est appliquée aux pixels. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch((cause: unknown) => {
    throw new PhotoUnreadable('Photo illisible', { cause })
  })
  let photo: Blob | null
  try {
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    const context = canvas.getContext('2d')
    if (context === null) throw new PhotoUnreadable('Pas de canevas')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
  } finally {
    bitmap.close()
  }
  if (photo === null) throw new PhotoUnreadable('Photo non encodée')
  if (photo.size > PHOTO_MAX_BYTES) throw new PhotoTooHeavy('Photo trop lourde')
  return photo
}
