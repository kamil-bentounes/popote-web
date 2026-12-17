import type { QueryClient } from '@tanstack/react-query'
import { cheminSur } from '../api/chemin-sur'
import { evenements, type Emetteur } from '../api/evenements'
import { routesProtegees } from '../api/routes-protegees'
import { raisonDuCode } from './raison-du-retour'
import type { RaisonDuRetour } from './raison-du-retour'
import { ecouteLesFins, oublieLaSession, retiensLaSession } from './session-vue'
import type { creeRouteur } from '../router'

const PROTEGEES: ReadonlySet<string> = new Set(routesProtegees)

interface Options {
  queryClient: QueryClient
  routeur: ReturnType<typeof creeRouteur>
  emetteur?: Emetteur
}

/**
 * La session a expiré, a été fermée ailleurs (`session_fermee`) ou son compte supprimé (`compte_supprime`), ou la personne l'a finie
 * dans un autre onglet (`oublieLaSession(fin)`) : une `401` sur une route qui exige une session (celles du `security` du contrat,
 * `routes-protegees.ts`, sans liste écrite à la main) alors que cette page avait une session. Le flux vide le cache (plus aucune donnée
 * privée en mémoire), puis mène à « Entrer » avec la raison (`expiree`, `fermee`, `supprime` ou `retiree`) et la page à retrouver,
 * UNE seule fois même si plusieurs requêtes reçoivent leur `401` ensemble. Ne s'y fie pas : une `401` sur `POST /api/v1/sessions`
 * (identifiants refusés) est l'affaire du formulaire ; une page qui n'a jamais eu de session n'est pas « expirée » (la garde renvoie à
 * « Entrer », et ne dit « déconnecté » que sur `session_fermee`) : « avait une session » veut dire qu'une route protégée a répondu avec
 * succès dans cette page, et non que `moi` est en cache (il est collecté après 5 minutes) ; déjà sur « Entrer », il n'y a plus rien à faire,
 * et l'invitation, publique, mène elle-même une page sans session.
 * Chaque réponse d'une route protégée dit aussi à l'appareil si une session y est ouverte (`session-vue.ts`), que la porte relit, même
 * reçue sur « Entrer ». Rend la fonction qui arrête l'écoute.
 */
export function suitLaSession({ queryClient, routeur, emetteur = evenements }: Options): () => void {
  let enCours = false
  let avaitUneSession = false
  // La fin que la personne a voulue dans un autre onglet : la `401 pas_de_session` qui suit n'est pas une expiration.
  let finVoulueAilleurs: RaisonDuRetour | undefined
  const arreteLesFins = ecouteLesFins((raison) => (finVoulueAilleurs = raison))
  const arreteLesReponses = emetteur.sur('requete:fin', ({ methode, chemin, issue, statut }) => {
    if (issue === 'reponse' && statut !== undefined && statut < 300 && PROTEGEES.has(`${methode} ${chemin}`)) {
      avaitUneSession = true
      finVoulueAilleurs = undefined
      retiensLaSession()
    }
  })
  const arreteLes401 = emetteur.sur('non-authentifie', ({ methode, chemin, code }) => {
    const route = `${methode} ${chemin}`
    if (!PROTEGEES.has(route)) return
    oublieLaSession()
    if (enCours || !avaitUneSession) return
    // La page où l'on va, non celle que l'on quitte : la `401` peut venir du chargement de la suivante.
    const { pathname, searchStr } = routeur.latestLocation
    // Sur « Entrer » et ses écrans (le code, la clé) : il n'y a plus rien à reprendre. L'invitation est publique et lit elle-même une
    // `401` comme « pas de session » : la détourner vers « Entrer » perdrait son jeton, gardé en mémoire de la page.
    if (pathname === '/entrer' || pathname.startsWith('/entrer/') || pathname === '/invitation') return
    enCours = true
    avaitUneSession = false
    const raison = raisonDuCode(code) ?? finVoulueAilleurs ?? 'expiree'
    // Le chemin et la requête de la page où l'on était, jamais l'adresse entière ni le fragment ; `cheminSur` refuse le reste. Un
    // compte supprimé n'a plus de page à retrouver.
    const retour = raison === 'supprime' ? undefined : cheminSur(pathname + searchStr)
    queryClient.clear()
    void (async () => {
      try {
        await routeur.navigate({ to: '/entrer', search: { raison, retour } })
      } finally {
        enCours = false
      }
    })()
  })
  return () => {
    arreteLesFins()
    arreteLesReponses()
    arreteLes401()
  }
}
