import './styles/index.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { nettoieAncienFrontDe } from './ancien-front'
import { evenements } from './api/evenements'
import { creeQueryClient } from './api/query-client'
import { recentErrors } from './api/recent-errors'
import { watchKeptKitchens } from './cooking/kept-kitchen'
import { startErrorTracking } from './error-tracking/report'
import { holdRouterReloadWhileOffline } from './etats/hold-router-reload'
import { demarreReseau } from './etats/reseau'
import { FiletDeDernierRecours } from './etats/FiletDeDernierRecours'
import { reveil } from './etats/reveil'
import { suitLaSession } from './etats/session-expiree'
import { suitLeFoyer } from './etats/sans-foyer'
import { MiseAJour } from './pwa/MiseAJour'
import { serviceWorkerContainer, watchTakeover } from './pwa/new-version'
import { creeRouteur } from './router'
import { MotionProvider } from './ui/MotionProvider'

// Le tout premier : une prise de main du nouveau service worker faite avant l'écoute laisserait la page sur l'ancienne version.
const takeover = watchTakeover(serviceWorkerContainer())
// Avant tout le reste : la garde de session lance sa requête dans `router.load()`, et la machine ignore les requêtes déjà en vol.
reveil.demarre()
demarreReseau()
holdRouterReloadWhileOffline(window)
// L'écran de signalement se charge à la demande : il doit trouver les erreurs d'avant lui, dont celle qui y a mené.
recentErrors.listen(evenements)
nettoieAncienFrontDe(window)

const queryClient = creeQueryClient()
const routeur = creeRouteur({ queryClient })
startErrorTracking(window, () => routeur.state.matches.at(-1)?.fullPath)
suitLaSession({ queryClient, routeur })
suitLeFoyer({ queryClient, routeur })
watchKeptKitchens({ queryClient })

const racine = document.getElementById('root')
if (!racine) throw new Error('#root introuvable dans index.html')
createRoot(racine).render(
  <StrictMode>
    {/* Le dernier filet, autour de tout : la racine des routes, le routeur ou un fournisseur qui plante donne une page, jamais un écran blanc. */}
    <FiletDeDernierRecours>
      <QueryClientProvider client={queryClient}>
        <MotionProvider>
          <RouterProvider router={routeur} />
          {/* Inscrit le service worker et propose la nouvelle version : hors du routeur, il survit à toute erreur de route. */}
          <MiseAJour takeover={takeover} />
        </MotionProvider>
      </QueryClientProvider>
    </FiletDeDernierRecours>
  </StrictMode>,
)
