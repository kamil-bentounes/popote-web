import { session } from '../textes/session'
import { Block } from '../ui/Block'
import { CadreEtat } from './CadreEtat'
import { useAnnonce } from './useAnnonce'

/**
 * Ce que l'on voit à « Entrer » quand la session a expiré (`?raison=expiree`) : la marmite inquiète et la phrase, dite par la SEULE
 * région `status` de l'écran (la marmite est décorative, sans `annonce`). Ce n'est pas une alerte : rien n'a échoué, il faut se
 * reconnecter. La région est montée vide et reçoit sa phrase après le montage. `marmite={false}` : la porte de « Entrer » a déjà la sienne.
 */
export function SessionExpiree({ marmite = true }: { marmite?: boolean }) {
  const dite = useAnnonce(session.expiree)
  // Sans marmite (la porte de « Entrer » a la sienne, inquiète) : le bloc seul, avec la même région.
  if (!marmite) {
    return (
      <Block className="px-4 py-3 text-center">
        <output>{dite}</output>
      </Block>
    )
  }
  return (
    <CadreEtat marmite="inquiet">
      <output className="block">{dite}</output>
    </CadreEtat>
  )
}
