import { createContext, useContext, useLayoutEffect, type Dispatch, type SetStateAction } from 'react'

/**
 * Le compte des écrans montés qui cachent la barre « Parle-moi », tenu par la coque connectée. Un écran d'erreur rendu par une
 * frontière ne change pas l'état des routes du routeur : c'est donc l'écran qui le dit. Un compte, non un drapeau : deux écrans
 * peuvent être montés ensemble, et le premier qui part ne doit pas rendre la barre au second.
 */
export const TalkBarHiders = createContext<Dispatch<SetStateAction<number>> | null>(null)

/** Cache la barre tant que l'écran qui l'appelle est monté ; ne fait rien hors de la coque connectée. */
export function useHidesTalkBar() {
  const setHiders = useContext(TalkBarHiders)
  // Avant la peinture : la barre ne passe pas une image au-dessus de l'écran qui la cache.
  useLayoutEffect(() => {
    if (!setHiders) return
    setHiders((count) => count + 1)
    return () => setHiders((count) => count - 1)
  }, [setHiders])
}
