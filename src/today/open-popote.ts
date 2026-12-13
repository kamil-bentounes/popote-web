import { createContext, useContext } from 'react'

/** Ce que la barre « Parle-moi » fait pour un autre écran que le sien. */
export interface TalkBarHandle {
  openPopote: () => void
}

/** Posé par la coque connectée : `null` quand elle ne montre pas la barre (pas de foyer, route sans barre, écran d'erreur). */
export const PopoteOpener = createContext<(() => void) | null>(null)

/** Ouvre Popote depuis un écran (« Une question » de l'aide) : sa feuille sur un téléphone, le champ de sa colonne sur PC ; `null` sans Popote. */
export const useOpenPopote = () => useContext(PopoteOpener)
