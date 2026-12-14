import { createFileRoute } from '@tanstack/react-router'
import { allHabitsOptions } from '../api/ressources/all-habits'
import { factsOptions } from '../api/ressources/assistant-facts'
import { isKnownGenre, rememberedGenreOptions, rememberedOptions } from '../api/ressources/remembered'
import { ErreurRoute } from '../etats/ErreurRoute'
import { RememberedScreen } from '../settings/remembered/RememberedScreen'
import { navigation } from '../textes/navigation'

// `cuisine_` : la page n'est pas dessinée dans « La cuisine », elle la remplace.
export const Route = createFileRoute('/_connecte/reglages/cuisine_/retenu')({
  loader: async ({ context: { queryClient } }) => {
    // « De toi » se lit sans retenir l'écran : une lecture en échec le dit à sa place.
    void queryClient.prefetchQuery(factsOptions)
    void queryClient.prefetchQuery(allHabitsOptions)
    const { genres } = await queryClient.ensureQueryData(rememberedOptions)
    await Promise.all(genres.flatMap(({ genre }) => (isKnownGenre(genre) ? [queryClient.ensureInfiniteQueryData(rememberedGenreOptions(genre))] : [])))
  },
  component: RememberedScreen,
  head: () => ({ meta: [{ title: navigation.titreRetenu }] }),
  errorComponent: ErreurRoute,
})
