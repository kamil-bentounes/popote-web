import type { QueryClient } from '@tanstack/react-query'
import { evenements, type Emetteur } from '../api/evenements'
import type { creeRouteur } from '../router'

// Les seules routes qu'une personne connectée sans foyer peut ouvrir (spec « Entrer », § 3 et § 6) : l'écran qui lui explique, son compte
// (télécharger ses données, supprimer) et l'invitation qui lui donnera un nouveau foyer. Puis les réglages qui restent à elle (spec « Foyer
// et réglages », § 3) : chacune de ces racines ouvre aussi ses sous-pages.
const SANS_FOYER_AUTORISEES = ['/sans-foyer', '/compte', '/invitation', '/reglages/notifications', '/reglages/donnees', '/reglages/aide', '/reglages/a-propos'] as const

// La page des réglages elle-même, sans ses sous-pages : elle n'y montre que les cartes ouvertes sans foyer.
const SANS_FOYER_SEULES = ['/reglages'] as const

/** Cette adresse est-elle ouverte à une personne sans foyer ? Le routeur ne distingue pas la casse : nous non plus. */
export function ouvertSansFoyer(chemin: string): boolean {
  // Un chemin qui n'est pas normalisé (`..`, `//`, `%`, `\`) n'est jamais admis : seul le chemin net ouvre la garde.
  if (/[%\\]/.test(chemin) || chemin.split('/').slice(1).some((segment, rang, segments) => segment === '.' || segment === '..' || (segment === '' && rang < segments.length - 1))) return false
  const minuscules = chemin.toLowerCase()
  return (
    SANS_FOYER_AUTORISEES.some((racine) => minuscules === racine || minuscules.startsWith(`${racine}/`)) ||
    SANS_FOYER_SEULES.some((seule) => minuscules === seule || minuscules === `${seule}/`)
  )
}

interface Options {
  queryClient: QueryClient
  routeur: ReturnType<typeof creeRouteur>
  emetteur?: Emetteur
}

/**
 * Une route du foyer a répondu `403 aucun_foyer` alors que la page croyait la personne dans un foyer (son foyer a pris fin ailleurs :
 * elle est partie, ou on l'a retirée). Le flux vide le cache (`moi` est périmée, le reste est celui du foyer d'avant), puis mène à « /sans-foyer », UNE seule fois même si plusieurs
 * requêtes reçoivent leur `403` ensemble. Déjà sur une route ouverte sans foyer, il n'y a rien à faire. Rend la fonction qui arrête l'écoute.
 */
export function suitLeFoyer({ queryClient, routeur, emetteur = evenements }: Options): () => void {
  let enCours = false
  return emetteur.sur('aucun-foyer', () => {
    const { pathname } = routeur.state.location
    // Sur « /entrer » : un `403` en retard après une expiration de session ne doit pas défaire le retour à « Entrer ».
    if (enCours || pathname === '/entrer' || ouvertSansFoyer(pathname)) return
    enCours = true
    // Tout ce que le foyer d'avant avait fait lire s'en va avec lui (budget, semaine…) : la personne peut rejoindre un autre foyer, `moi` se relit.
    queryClient.clear()
    void (async () => {
      try {
        await routeur.navigate({ to: '/sans-foyer', replace: true })
      } catch {
        // Une navigation refusée (la page change déjà) n'est pas une panne : rien à dire, l'écoute se rouvre.
      } finally {
        enCours = false
      }
    })()
  })
}
