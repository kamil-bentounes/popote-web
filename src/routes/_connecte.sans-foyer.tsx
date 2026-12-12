import { createFileRoute, redirect } from '@tanstack/react-router'
import { moiOptions } from '../api/ressources/moi'
import { PageSansFoyer } from '../compte/PageSansFoyer'
import { ErreurRoute } from '../etats/ErreurRoute'
import { navigation } from '../textes/navigation'

/**
 * La garde de `_connecte` y mène toute personne sans foyer. Une `moi` en cache qui dit encore un foyer (juste après un départ, ou une
 * adresse tapée) se relit : toujours dans un foyer, la personne va à l'accueil.
 */
export const Route = createFileRoute('/_connecte/sans-foyer')({
  loader: async ({ context }) => {
    if (!(await context.queryClient.ensureQueryData(moiOptions)).household) return
    const relue = await context.queryClient.fetchQuery({ ...moiOptions, staleTime: 0 })
    if (relue.household) throw redirect({ to: '/accueil', replace: true })
  },
  component: PageSansFoyer,
  head: () => ({ meta: [{ title: navigation.titreSansFoyer }] }),
  errorComponent: ErreurRoute,
})
