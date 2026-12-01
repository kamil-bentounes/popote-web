import { useEffect, useSyncExternalStore } from 'react'

// Un compteur en mémoire, jamais écrit dans le navigateur : une saisie n'est une donnée personnelle qu'à l'écran, et elle ne doit pas
// survivre à la page. Il sert à une seule chose : ne pas proposer de recharger l'appli tant qu'un formulaire est modifié.
let enCours = 0
const abonnes = new Set<() => void>()
const avertit = () => abonnes.forEach((abonne) => abonne())

/** Un formulaire modifié et pas encore envoyé appelle `useSaisieEnCours(modifie)` : la mise à jour attend qu'il soit fini. */
export function useSaisieEnCours(sale: boolean): void {
  useEffect(() => {
    if (!sale) return
    enCours += 1
    avertit()
    return () => {
      enCours -= 1
      avertit()
    }
  }, [sale])
}

/** Un formulaire est-il modifié en ce moment ? Lu par la mise à jour. */
export function useUneSaisieEstEnCours(): boolean {
  return useSyncExternalStore(
    (abonne) => {
      abonnes.add(abonne)
      return () => void abonnes.delete(abonne)
    },
    () => enCours > 0,
    () => false,
  )
}
