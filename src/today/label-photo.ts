/** Ce que l'API lit par photo d'étiquette. */
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024

// Assez pour lire le tableau nutritionnel d'un emballage photographié de près.
const LONGEST_SIDE = 2048
const JPEG_QUALITY = 0.85

/**
 * Une photo de téléphone dépasse souvent les 4 Mio que l'API lit : redessinée à 2048 px sur son grand côté, en JPEG, elle les tient
 * et l'étiquette reste lisible. Une photo assez légère part telle quelle. Rejette ce que le navigateur ne sait ni décoder ni réduire.
 */
export async function fitPhoto(photo: File): Promise<Blob> {
  if (photo.size <= MAX_PHOTO_BYTES) return photo
  const image = await createImageBitmap(photo)
  const canvas = document.createElement('canvas')
  try {
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height))
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('aucun dessin possible')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    image.close()
  }
  const fitted = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
  if (fitted === null) throw new Error('photo non encodée')
  if (fitted.size > MAX_PHOTO_BYTES) throw new Error('photo trop lourde, même réduite')
  return fitted
}
