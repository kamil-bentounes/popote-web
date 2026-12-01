import './styles/index.css'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { nettoieAncienFrontDe } from './ancien-front'
import { creeQueryClient } from './api/query-client'
import { demarreReseau } from './etats/reseau'
import { reveil } from './etats/reveil'
import { suitLaSession } from './etats/session-expiree'
import { creeRouteur } from './router'
import { MotionProvider } from './ui/MotionProvider'

// Avant tout : la garde de session lance sa requête dans `router.load()`, et la machine ignore les requêtes déjà en vol.
reveil.demarre()
demarreReseau()
nettoieAncienFrontDe(window)
// Tant que F22 n'a pas refait la PWA, rien ne doit retirer le `sw.js` qui remplace celui de l'ancien front.
registerSW({ immediate: true })

const queryClient = creeQueryClient()
const routeur = creeRouteur({ queryClient })
suitLaSession({ queryClient, routeur })

const racine = document.getElementById('root')
if (!racine) throw new Error('#root introuvable dans index.html')
createRoot(racine).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionProvider>
        <RouterProvider router={routeur} />
      </MotionProvider>
    </QueryClientProvider>
  </StrictMode>,
)
