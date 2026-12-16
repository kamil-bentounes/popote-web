import { createFileRoute, Outlet } from '@tanstack/react-router'
import { cheminSur } from '../api/chemin-sur'
import { capaciteDuNavigateur, oublieLaCle } from '../entrer/empreinte'
import { ErreurRoute } from '../etats/ErreurRoute'
import { raisonDuRetour, type RaisonDuRetour } from '../etats/raison-du-retour'
import { navigation } from '../textes/navigation'

/**
 * « Entrer » : la porte (`entrer.index.tsx`), le code (`entrer.code.tsx`) et la proposition d'empreinte (`entrer.cle.tsx`). Cette route ne
 * porte que ce qu'ils partagent : l'adresse où retourner une fois entré, la raison qui a ramené ici, et ce que le navigateur sait faire d'une
 * clé d'accès (lu avant le premier rendu : la porte ne change pas de forme sous les yeux).
 */
export const Route = createFileRoute('/entrer')({
  // Le validateur ne rend que ces deux paramètres, et un `retour` qui n'est qu'un chemin de l'appli. Le routeur recopie pourtant
  // les paramètres inconnus dans `search` : lire `retour` par `Route.useSearch()`, jamais par `location.search` (brut).
  validateSearch: (recherche: Record<string, unknown>): { retour?: string; raison?: RaisonDuRetour } => ({
    retour: cheminSur(recherche.retour),
    raison: raisonDuRetour(recherche.raison),
  }),
  beforeLoad: async ({ search }) => {
    // Le compte n'est plus, ou la clé de cet appareil vient d'être retirée : la porte redevient celle de l'adresse, lue après
    // (« Content de te revoir » mentirait, l'empreinte proposée serait refusée).
    if (search.raison === 'supprime' || search.raison === 'retiree') oublieLaCle()
    return { capacite: await capaciteDuNavigateur() }
  },
  component: Outlet,
  head: () => ({ meta: [{ title: navigation.titrePorte }] }),
  errorComponent: ErreurRoute,
})
