import type { QueryClient } from '@tanstack/react-query'
import { cheminSur } from '../api/chemin-sur'
import { evenements, type Emetteur } from '../api/evenements'
import { routesProtegees } from '../api/routes-protegees'
import type { creeRouteur } from '../router'

const PROTEGEES: ReadonlySet<string> = new Set(routesProtegees)

interface Options {
  queryClient: QueryClient
  routeur: ReturnType<typeof creeRouteur>
  emetteur?: Emetteur
}

/**
 * La session a expiré, ou a été fermée ailleurs (`session_fermee`) : une `401` sur une route qui exige une session (celles du
 * `security` du contrat, `routes-protegees.ts`, sans liste écrite à la main) alors que cette page avait une session. Le flux vide le
 * cache (plus aucune donnée privée en mémoire), puis mène à « Entrer » avec la raison (`expiree` ou `fermee`) et la page à retrouver,
 * UNE seule fois même si plusieurs requêtes reçoivent leur `401` ensemble. Ne s'y fie pas : une `401` sur `POST /api/v1/sessions`
 * (identifiants refusés) est l'affaire du formulaire ; une page qui n'a jamais eu de session n'est pas « expirée » (la garde renvoie à
 * « Entrer », et ne dit « déconnecté » que sur `session_fermee`) : « avait une session » veut dire qu'une route protégée a répondu avec
 * succès dans cette page, et non que `moi` est en cache (il est collecté après 5 minutes) ; déjà sur « Entrer », il n'y a plus rien à faire. Rend la fonction qui arrête l'écoute.
 */
export function suitLaSession({ queryClient, routeur, emetteur = evenements }: Options): () => void {
  let enCours = false
  let avaitUneSession = false
  const arreteLesReponses = emetteur.sur('requete:fin', ({ methode, chemin, issue, statut }) => {
    if (issue === 'reponse' && statut !== undefined && statut < 300 && PROTEGEES.has(`${methode} ${chemin}`)) avaitUneSession = true
  })
  const arreteLes401 = emetteur.sur('non-authentifie', ({ methode, chemin, fermee }) => {
    const route = `${methode} ${chemin}`
    if (enCours || !PROTEGEES.has(route) || !avaitUneSession) return
    const { pathname, searchStr } = routeur.state.location
    // Sur « Entrer » et ses écrans (le code, la clé) : il n'y a plus rien à reprendre.
    if (pathname === '/entrer' || pathname.startsWith('/entrer/')) return
    enCours = true
    avaitUneSession = false
    // Le chemin et la requête de la page où l'on était, jamais l'adresse entière ni le fragment ; `cheminSur` refuse le reste.
    const retour = cheminSur(pathname + searchStr)
    queryClient.clear()
    void (async () => {
      try {
        await routeur.navigate({ to: '/entrer', search: { raison: fermee ? 'fermee' : 'expiree', retour } })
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
