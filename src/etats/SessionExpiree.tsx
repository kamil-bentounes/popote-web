import { session } from '../textes/session'
import { CadreEtat } from './CadreEtat'
import { useAnnonce } from './useAnnonce'

/**
 * Ce que l'on voit à « Entrer » quand la session a expiré (`?raison=expiree`) : la marmite inquiète et la phrase, dite par la SEULE
 * région `status` de l'écran (la marmite est décorative, sans `annonce`). Ce n'est pas une alerte : rien n'a échoué, il faut se
 * reconnecter. La région est montée vide et reçoit sa phrase après le montage.
 */
export function SessionExpiree() {
  const dite = useAnnonce(session.expiree)
  return (
    <CadreEtat marmite="inquiet">
      <output className="block">{dite}</output>
    </CadreEtat>
  )
}
