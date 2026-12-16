import type { Emetteur } from './evenements'

// Ce qu'un signalement joint de ses dernières erreurs (spec « Foyer et réglages », § 10.1) : leur numéro, jamais leur contenu, et
// seulement à la forme que le serveur valide (son `uuid4().hex`) ; un autre numéro n'est pas gardé. En mémoire : rien ne survit à la page.
const KEPT = 3
const REQUEST_ID = /^[0-9a-f]{32}$/

export function createRecentErrors() {
  let references: readonly string[] = []
  return {
    /** Rend de quoi se débrancher. */
    listen: (emetteur: Emetteur) =>
      emetteur.sur('reponse:echec', ({ reference }) => {
        if (reference !== null && REQUEST_ID.test(reference)) references = [reference, ...references].slice(0, KEPT)
      }),
    list: () => references,
  }
}

/** Celles de l'appli, le plus récent d'abord ; `main.tsx` les branche au démarrage. */
export const recentErrors = createRecentErrors()
