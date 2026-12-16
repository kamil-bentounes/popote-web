import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, Navigate, Outlet, useChildMatches } from '@tanstack/react-router'
import { sessionOptions } from '../api/ressources/cooking'
import { parisToday } from '../budget/calendar'
import { cooking as texts } from '../textes/cooking'
import { Block } from '../ui/Block'
import { classes } from '../ui/classes'
import { Fleche } from '../ui/icones'
import { Screen } from '../ui/Screen'
import { destinationOf, isStaged, pageShows, type Destination, type SessionPage } from './places'
import { sessionName } from './phrases'
import { SessionStages } from './SessionStages'

const route = getRouteApi('/_connecte/cuisiner/session/$id')

const PAGE_OF_ROUTE: Record<string, SessionPage> = {
  '/_connecte/cuisiner/session/$id/menu': 'menu',
  '/_connecte/cuisiner/session/$id/plan': 'plan',
  '/_connecte/cuisiner/session/$id/cuisine': 'cuisine',
  '/_connecte/cuisiner/session/$id/ranger': 'ranger',
}

// Sur PC (§ 15) : le menu et le plan en deux colonnes, la cuisine sur toute la largeur ; le rangement garde sa colonne, centrée.
const WIDTH: Record<SessionPage, string> = {
  menu: 'min-[900px]:max-w-300',
  plan: 'min-[900px]:max-w-300',
  cuisine: 'min-[900px]:max-w-none min-[900px]:px-8',
  ranger: '',
}

const BACK =
  'lien grid size-11.5 shrink-0 place-items-center rounded-petit border-[length:var(--trait)] border-encre bg-papier p-0 shadow-dur-petit'

/**
 * Une session (spec du monde Cuisiner, § 3) : ses quatre étapes en haut, l'écran de son étape en dessous, sur la nuit en cuisine.
 * Une adresse à une étape qui n'est pas la sienne mène à l'étape en cours, sans laisser l'adresse quittée dans l'historique : aucun
 * écran n'agit sur une session dans un état qui n'est pas le sien. La session se relit (une minute, le retour sur l'écran) : celle que l'autre téléphone fait
 * avancer emmène celui-ci à sa nouvelle étape ; finie ou annulée, elle ramène à l'entrée du monde, sauf sur le rangement qui vient de
 * la ranger. Rouverte sans réseau, la cuisine gardée sur l'appareil s'ouvre avant que la session se lise : son état est celui que la
 * cuisine a gardé (§ 19).
 */
export function SessionScreen() {
  const { id } = route.useParams()
  // Lue par la route avant l'écran, sauf dans la cuisine rouverte sans réseau.
  const session = useQuery(sessionOptions(id)).data
  const reopened = route.useRouteContext({
    select: ({ reopenedKitchen }) => (reopenedKitchen?.session === id ? reopenedKitchen : null),
  })
  const state = session?.state ?? reopened?.kitchen.session_state ?? 'cancelled'
  const labels = session ?? reopened?.labels
  const page = useChildMatches({ select: (matches) => PAGE_OF_ROUTE[matches[0]?.routeId ?? ''] ?? null })

  if (!isStaged(state) || page === null || !pageShows(page, state)) return <GoTo id={id} destination={destinationOf(state)} />

  const content = (
    <div className={classes('mx-auto flex w-full max-w-180 flex-col gap-4 px-4 pt-4 pb-8', WIDTH[page])}>
      <header className="flex items-center gap-2">
        <Link to="/cuisiner" aria-label={texts.backToWorld} className={BACK}>
          <Fleche className="size-5 rotate-180" />
        </Link>
        <h1 className="sr-seul">{labels == null ? texts.kitchenOffline : sessionName(labels, parisToday())}</h1>
        <SessionStages id={id} state={state} />
      </header>
      <Outlet />
    </div>
  )
  // La cuisine se lit de loin, sur la nuit (§ 11.1) ; `ecran-nuit` assombrit aussi la page autour (`base.css`).
  if (page === 'cuisine') return <div className="ecran-nuit min-h-dvh bg-nuit text-papier">{content}</div>
  return <Screen className="min-h-dvh">{content}</Screen>
}

function GoTo({ id, destination }: { id: string; destination: Destination }) {
  switch (destination) {
    case 'entree':
      return <Navigate to="/cuisiner" replace />
    case 'courses':
      return <Navigate to="/courses" replace />
    case 'menu':
      return <Navigate to="/cuisiner/session/$id/menu" params={{ id }} replace />
    case 'plan':
      return <Navigate to="/cuisiner/session/$id/plan" params={{ id }} replace />
    case 'cuisine':
      return <Navigate to="/cuisiner/session/$id/cuisine" params={{ id }} replace />
    case 'ranger':
      return <Navigate to="/cuisiner/session/$id/ranger" params={{ id }} replace />
  }
}

/** L'écran d'une étape qui n'est pas encore construit : la session et ses étapes sont là, son contenu arrive. */
export function StepSoon() {
  return <Block className="px-5 py-4 text-texte">{texts.stepSoon}</Block>
}
