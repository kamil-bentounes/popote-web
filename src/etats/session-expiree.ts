import type { QueryClient } from '@tanstack/react-query'
import { cheminSur } from '../api/chemin-sur'
import { evenements, type Emetteur } from '../api/evenements'
import { routesProtegees } from '../api/routes-protegees'
import type { creeRouteur } from '../router'

const PROTEGEES: ReadonlySet<string> = new Set(routesProtegees)

// Une 401 qui ne dit pas « session expirée » : le changement de mot de passe fait tourner le cookie de la session courante, et un second
// changement simultané (un double envoi) reçoit 401 alors que la session est bonne (contrat, `PUT /api/v1/me/password`).
const SANS_EXPIRATION: ReadonlySet<string> = new Set(['PUT /api/v1/me/password'])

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
 * une page qui n'a jamais eu de session n'est pas « expirée » (la garde renvoie à « Entrer » sans rien dire) : « avait une session »
 * veut dire qu'une route protégée a répondu avec succès dans cette page, et non que `moi` est en cache (il est collecté après 5 minutes) ;
 * déjà sur « Entrer », il n'y a plus rien à faire. Rend la fonction qui arrête l'écoute.
 */
export function suitLaSession({ queryClient, routeur, emetteur = evenements }: Options): () => void {
  let enCours = false
  let avaitUneSession = false
  const arreteLesReponses = emetteur.sur('requete:fin', ({ methode, chemin, issue, statut }) => {
    if (issue === 'reponse' && statut !== undefined && statut < 300 && PROTEGEES.has(`${methode} ${chemin}`)) avaitUneSession = true
  })
  const arreteLes401 = emetteur.sur('non-authentifie', ({ methode, chemin }) => {
    const route = `${methode} ${chemin}`
    if (enCours || !PROTEGEES.has(route) || SANS_EXPIRATION.has(route) || !avaitUneSession) return
    const { pathname, searchStr } = routeur.state.location
    if (pathname === '/entrer') return
    enCours = true
    avaitUneSession = false
    // Le chemin et la requête de la page où l'on était, jamais l'adresse entière ni le fragment ; `cheminSur` refuse le reste.
    const retour = cheminSur(pathname + searchStr)
    queryClient.clear()
    void (async () => {
      try {
        await routeur.navigate({ to: '/entrer', search: { raison: 'expiree', retour } })
      } finally {
        enCours = false
      }
    })()
  })
  return () => {
    arreteLesReponses()
    arreteLes401()
  }
}
