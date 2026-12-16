import { session } from '../textes/session'
import { Block } from '../ui/Block'
import { CadreEtat } from './CadreEtat'
import type { RaisonDuRetour } from './raison-du-retour'
import { useAnnonce } from './useAnnonce'

/**
 * Ce que l'on voit à « Entrer » quand la session a expiré (`?raison=expiree`), a été fermée ailleurs (`fermee`), que son compte est
 * supprimé (`supprime`) ou que la clé qui l'avait ouverte vient d'être retirée (`retiree`) : la marmite inquiète et la phrase, dite
 * par la SEULE région `status` de l'écran (la marmite est décorative, sans `annonce`). Ce n'est pas une alerte : rien n'a échoué, il
 * faut se reconnecter. La région est montée vide et reçoit sa phrase après le montage. `marmite={false}` : la porte de « Entrer » a
 * déjà la sienne.
 */
export function SessionExpiree({ marmite = true, raison = 'expiree' }: { marmite?: boolean; raison?: RaisonDuRetour }) {
  const dite = useAnnonce(session[raison])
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
