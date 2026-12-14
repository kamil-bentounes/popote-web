/*
 * La première photo de la dernière lecture en photos, gardée en mémoire seulement : au récapitulatif, elle peut devenir la photo
 * du plat (« Garder cette photo pour le plat », spec § 8.6), et rien ne la garde sans qu'on le demande. Une seule à la fois, pour
 * qu'aucune ne s'accumule ; un rechargement l'oublie, comme la recette gardée.
 */
let remembered: { draftId: string; photo: Blob } | null = null

export function rememberDishPhoto(draftId: string, photo: Blob) {
  remembered = { draftId, photo }
}

export function dishPhotoOf(draftId: string): Blob | null {
  return remembered?.draftId === draftId ? remembered.photo : null
}

export function forgetDishPhoto(draftId: string) {
  if (remembered?.draftId === draftId) remembered = null
}
