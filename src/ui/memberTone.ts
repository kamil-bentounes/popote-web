/** Les six couleurs de membre, dans l'ordre des places de l'API (`color_slot`, de 1 à 6). */
export const MEMBER_TONES = ['jaune', 'menthe', 'ciel', 'rose', 'orange', 'lilas'] as const
export type MemberTone = (typeof MEMBER_TONES)[number]

/** La couleur d'une place ; une place hors du contrat (de 1 à 6) prend la première plutôt que rien. */
export const memberTone = (colorSlot: number): MemberTone => MEMBER_TONES[colorSlot - 1] ?? 'jaune'

/**
 * La couleur de qui a la place `colorSlot` parmi celles du foyer (`taken`) ; une place encore sans personne (nulle) prend la première
 * libre, celle que sa personne recevra en arrivant (R-C9).
 */
export const toneAmong = (colorSlot: number | null, taken: readonly (number | null)[]): MemberTone =>
  colorSlot === null ? (MEMBER_TONES.find((_, index) => !taken.includes(index + 1)) ?? MEMBER_TONES[0]) : memberTone(colorSlot)
