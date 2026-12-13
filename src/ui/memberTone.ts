/** Les six couleurs de membre, dans l'ordre des places de l'API (`color_slot`, de 1 à 6). */
export const MEMBER_TONES = ['jaune', 'menthe', 'ciel', 'rose', 'orange', 'lilas'] as const
export type MemberTone = (typeof MEMBER_TONES)[number]

/** La couleur d'une place ; une place hors du contrat (de 1 à 6) prend la première plutôt que rien. */
export const memberTone = (colorSlot: number): MemberTone => MEMBER_TONES[colorSlot - 1] ?? 'jaune'
