import type { QueryClient } from '@tanstack/react-query'
import { moiOptions, type Moi } from '../api/ressources/moi'
import { raisonDuRetour, type RaisonDuRetour } from './raison-du-retour'

/*
 * Une session a-t-elle été vue ouverte sur cet appareil, sans qu'on la voie finir ? Le cookie de session n'est pas lisible par la page :
 * `suitLaSession` le retient de chaque réponse d'une route protégée (réussie : ouverte ; `401` : finie), « Me déconnecter » et la
 * suppression du compte l'oublient. La porte ne relit `moi` que dans ce cas : quelqu'un qui n'est jamais entré ici ne coûte aucun appel,
 * et aucune `401` au journal du navigateur. Ce n'est qu'un indice : la porte croit `moi`, jamais lui. Rien de la personne n'y est écrit. La
 * mémoire de la page double le drapeau : un stockage refusé (navigation privée, quota) ne lève pas.
 */
const SESSION_VUE = 'popote:session-vue'
const CANAL_DES_FINS = 'popote:fin-de-session'
let enMemoire = false

function drapeauDuNavigateur(): boolean {
  try {
    return localStorage.getItem(SESSION_VUE) === '1'
  } catch {
    return false
  }
}

export const sessionVueIci = (): boolean => enMemoire || drapeauDuNavigateur()

export const retiensLaSession = (): void => {
  // Écrit à chaque réponse, pas une fois par page : un autre onglet a pu se déconnecter entre-temps.
  enMemoire = true
  try {
    localStorage.setItem(SESSION_VUE, '1')
  } catch {
    // La mémoire de la page suffit jusqu'au rechargement.
  }
}

/**
 * Oublie la session. `fin` : la personne l'a finie ici (« Me déconnecter », la suppression du compte, l'empreinte de cette session
 * retirée) ; les autres onglets de l'appareil, qui partagent le cookie, l'apprennent (`ecouteLesFins`), sans rien écrire dans le stockage.
 */
export const oublieLaSession = (fin?: RaisonDuRetour): void => {
  enMemoire = false
  try {
    localStorage.removeItem(SESSION_VUE)
  } catch {
    // Rien d'écrit, rien à effacer.
  }
  if (fin === undefined || typeof BroadcastChannel === 'undefined') return
  const canal = new BroadcastChannel(CANAL_DES_FINS)
  canal.postMessage(fin)
  canal.close()
}

/** Écoute les fins de session voulues dans un autre onglet ; un message qui n'est pas une raison est ignoré. Rend la fonction qui arrête. */
export function ecouteLesFins(surFin: (raison: RaisonDuRetour) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined
  const canal = new BroadcastChannel(CANAL_DES_FINS)
  canal.onmessage = ({ data }: MessageEvent<unknown>) => {
    const raison = raisonDuRetour(data)
    if (raison !== undefined) surFin(raison)
  }
  return () => canal.close()
}

/**
 * Écoute les sessions vues ouvertes dans un autre onglet de l'appareil : son drapeau passe à « vue ». Le navigateur ne prévient que les
 * autres onglets, et seulement quand la valeur change : une entrée, pas chaque réponse. Rend la fonction qui arrête.
 */
export function ecouteLesOuvertures(surOuverture: () => void): () => void {
  const ecoute = ({ key, newValue }: StorageEvent) => {
    if (key === SESSION_VUE && newValue === '1') surOuverture()
  }
  window.addEventListener('storage', ecoute)
  return () => window.removeEventListener('storage', ecoute)
}

/**
 * La personne de la session ouverte, ou `null`. Seule une `moi` relue le dit, et seulement si une session a été vue ici : pas celle du
 * cache, qui survit un instant à « Me déconnecter ». Tout échec (`401`, panne, pas de réseau) vaut `null`, sans reprise. Une API endormie
 * fait attendre.
 */
export async function moiDeLaSession(queryClient: QueryClient): Promise<Moi | null> {
  if (!sessionVueIci()) return null
  return queryClient.fetchQuery({ ...moiOptions, staleTime: 0, retry: false, networkMode: 'always' }).catch(() => null)
}
