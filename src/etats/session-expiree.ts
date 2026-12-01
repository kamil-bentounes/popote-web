import type { QueryClient } from '@tanstack/react-query'
import { cheminSur } from '../api/chemin-sur'
import { evenements, type Emetteur } from '../api/evenements'
import { moiOptions } from '../api/ressources/moi'
import { routesProtegees } from '../api/routes-protegees'
import type { creeRouteur } from '../router'

const PROTEGEES: ReadonlySet<string> = new Set(routesProtegees)

interface Options {
  queryClient: QueryClient
  routeur: ReturnType<typeof creeRouteur>
  emetteur?: Emetteur
}

/**
 * La session a expiré : une `401` sur une route qui exige une session (celles du `security` du contrat, `routes-protegees.ts`,
 * sans liste écrite à la main) alors que cette page avait une session. Le flux vide le cache (plus aucune donnée privée en
 * mémoire), puis mène à « Entrer » avec la raison et la page à retrouver, UNE seule fois même si plusieurs requêtes reçoivent
 * leur `401` ensemble. Ne s'y fie pas : une `401` sur `POST /api/v1/sessions` (identifiants refusés) est l'affaire du formulaire ;
 * une page qui n'a jamais eu de session (`moi` absent du cache : la garde a déjà renvoyé à « Entrer ») n'est pas « expirée » ;
 * déjà sur « Entrer », il n'y a plus rien à faire. Rend la fonction qui arrête l'écoute.
 */
export function suitLaSession({ queryClient, routeur, emetteur = evenements }: Options): () => void {
  let enCours = false
  return emetteur.sur('non-authentifie', ({ methode, chemin }) => {
    if (enCours || !PROTEGEES.has(`${methode} ${chemin}`)) return
    if (queryClient.getQueryData(moiOptions.queryKey) === undefined) return
    const { pathname, searchStr } = routeur.state.location
    if (pathname === '/entrer') return
    enCours = true
    // Le chemin et la requête de la page où l'on était, jamais l'adresse entière ni le fragment ; `cheminSur` refuse le reste.
    const retour = cheminSur(pathname + searchStr)
    queryClient.clear()
    void routeur.navigate({ to: '/entrer', search: { raison: 'expiree', retour } }).finally(() => {
      enCours = false
    })
  })
}
