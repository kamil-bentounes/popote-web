/**
 * Un texte tel qu'on le lit à l'écran, et tel que Testing Library et `toHaveTextContent` lisent la page : espaces
 * resserrées en une espace simple, l'espace fine insécable d'avant « ? » comprise. Une phrase du catalogue passe par
 * lui pour se retrouver dans la page qui l'affiche.
 */
export const plain = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim()
