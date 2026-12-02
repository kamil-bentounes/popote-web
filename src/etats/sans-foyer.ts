import type { QueryClient } from '@tanstack/react-query'
import { evenements, type Emetteur } from '../api/evenements'
import { moiOptions } from '../api/ressources/moi'
import type { creeRouteur } from '../router'

// Les seules routes qu'une personne connectée sans foyer peut ouvrir (spec « Entrer », § 3 et § 6) : l'écran qui lui explique, son compte
// (télécharger ses données, supprimer) et l'invitation qui lui donnera un nouveau foyer.
const SANS_FOYER_AUTORISEES = ['/sans-foyer', '/compte', '/invitation'] as const

/** Cette adresse est-elle ouverte à une personne sans foyer ? Le routeur ne distingue pas la casse : nous non plus. */
export function ouvertSansFoyer(chemin: string): boolean {
  const minuscules = chemin.toLowerCase()
  return SANS_FOYER_AUTORISEES.some((racine) => minuscules === racine || minuscules.startsWith(`${racine}/`))
}

interface Options {
  queryClient: QueryClient
  routeur: ReturnType<typeof creeRouteur>
  emetteur?: Emetteur
}

/**
 * Une route du foyer a répondu `403 aucun_foyer` alors que la page croyait la personne dans un foyer (son foyer a pris fin ailleurs :
 * elle est partie, ou on l'a retirée). Le flux oublie `moi`, périmée, puis mène à « /sans-foyer », UNE seule fois même si plusieurs
 * requêtes reçoivent leur `403` ensemble. Déjà sur une route ouverte sans foyer, il n'y a rien à faire. Rend la fonction qui arrête l'écoute.
 */
export function suitLeFoyer({ queryClient, routeur, emetteur = evenements }: Options): () => void {
  let enCours = false
  return emetteur.sur('aucun-foyer', () => {
    if (enCours || ouvertSansFoyer(routeur.state.location.pathname)) return
    enCours = true
    queryClient.removeQueries({ queryKey: moiOptions.queryKey })
    void (async () => {
      try {
        await routeur.navigate({ to: '/sans-foyer', replace: true })
      } finally {
        enCours = false
      }
    })()
  })
}
