import { createFileRoute, Outlet } from '@tanstack/react-router'
import { cheminSur } from '../api/chemin-sur'
import { ErreurRoute } from '../etats/ErreurRoute'
import { entrer } from '../textes/entrer'

/**
 * « Entrer » : la porte (`entrer.index.tsx`), le code (`entrer.code.tsx`) et, plus tard, la clé d'accès. Cette route ne porte que ce qu'elles
 * partagent : l'adresse où retourner une fois entré, et la raison qui a ramené ici.
 */
export const Route = createFileRoute('/entrer')({
  // Le validateur ne rend que ces deux paramètres, et un `retour` qui n'est qu'un chemin de l'appli. Le routeur recopie pourtant
  // les paramètres inconnus dans `search` : lire `retour` par `Route.useSearch()`, jamais par `location.search` (brut).
  validateSearch: (recherche: Record<string, unknown>): { retour?: string; raison?: 'expiree' } => ({
    retour: cheminSur(recherche.retour),
    raison: recherche.raison === 'expiree' ? 'expiree' : undefined,
  }),
  component: Outlet,
  head: () => ({ meta: [{ title: entrer.titrePorte }] }),
  errorComponent: ErreurRoute,
})
