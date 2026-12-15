// Le seul point de contact entre la couche API et les états transverses (réveil, limite, réseau, session) :
// ils s'y abonnent sans toucher à `client.ts`.
export type Evenements = {
  /** `reveilGere` : l'écran qui attend la réponse dit lui-même le réveil de l'API (le mode vocal) ; l'écran de réveil ne le recouvre pas. */
  'requete:debut': { id: string; methode: string; chemin: string; reveilGere?: boolean }
  'requete:fin': { id: string; methode: string; chemin: string; issue: 'reponse' | 'coupure' | 'delai' | 'annulee'; statut?: number }
  /** Une réponse en échec ; `reference` est son `X-Request-Id`, tel que reçu : les dernières erreurs en gardent le numéro (§ 10.1). */
  'reponse:echec': { methode: string; chemin: string; statut: number; reference: string | null }
  limite: { methode: string; chemin: string; retryApresS: number }
  /** `code` : celui du problème de l'API (`session_fermee`, `compte_supprime`…), `null` pour un corps qui n'en dit pas. */
  'non-authentifie': { methode: string; chemin: string; code: string | null }
  /** Une route du foyer a répondu `403 aucun_foyer` : la personne est connectée mais n'a plus de foyer. */
  'aucun-foyer': { methode: string; chemin: string }
  'reseau:erreur': { methode: string; chemin: string; nature: 'coupure' | 'delai' }
}

type Ecouteur<N extends keyof Evenements> = (donnees: Evenements[N]) => void
type Ecouteurs = { [N in keyof Evenements]: Set<Ecouteur<N>> }

// Une erreur d'abonné ne doit ni faire échouer l'appel qui l'a émise ni rester muette : on la relance hors de l'appel,
// où `window.onerror` (puis le suivi des erreurs) la voit.
const relance = (erreur: unknown) => queueMicrotask(() => { throw erreur })

export function creeEmetteur(signale: (erreur: unknown) => void = relance) {
  const ecouteurs: Ecouteurs = {
    'requete:debut': new Set(),
    'requete:fin': new Set(),
    'reponse:echec': new Set(),
    limite: new Set(),
    'non-authentifie': new Set(),
    'aucun-foyer': new Set(),
    'reseau:erreur': new Set(),
  }
  // TypeScript ne relie pas la clé de `ecouteurs` à son type d'écouteur : une seule conversion, ici.
  const de = <N extends keyof Evenements>(nom: N) => ecouteurs[nom] as Set<Ecouteur<N>>
  return {
    sur<N extends keyof Evenements>(nom: N, ecouteur: Ecouteur<N>): () => void {
      // Une enveloppe par abonnement : la même fonction abonnée deux fois reste deux abonnements, que le `Set` ne fusionne pas.
      const abonnement: Ecouteur<N> = (donnees) => ecouteur(donnees)
      de(nom).add(abonnement)
      return () => void de(nom).delete(abonnement)
    },
    emet<N extends keyof Evenements>(nom: N, donnees: Evenements[N]): void {
      for (const ecouteur of [...de(nom)]) {
        try {
          ecouteur(donnees)
        } catch (erreur) {
          signale(erreur)
        }
      }
    },
  }
}

export type Emetteur = ReturnType<typeof creeEmetteur>

export const evenements: Emetteur = creeEmetteur()
