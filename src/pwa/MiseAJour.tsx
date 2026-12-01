import { useMutationState } from '@tanstack/react-query'
import { useId } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useAnnonce } from '../etats/useAnnonce'
import { pwa } from '../textes/pwa'
import { Button } from '../ui/Button'
import { useUneSaisieEstEnCours } from './saisie-en-cours'

/**
 * La mise à jour de l'appli. Le service worker est inscrit ici, par un module (jamais par un `<script>` en ligne, que la CSP refuse), et
 * le nouveau attend : quand il est prêt, une phrase le dit dans une région `status` présente dès le premier rendu et un bouton propose de
 * recharger. JAMAIS de rechargement sans clic. Le bouton attend (`pause`, il reste focalisable) tant qu'une saisie est modifiée
 * (`useSaisieEnCours`) ou qu'une écriture n'est pas partie (`pending` : une écriture suspendue hors ligne l'est aussi) : recharger les
 * perdrait. Il se libère tout seul. Ni Motion ni `Enter` : ce bandeau ne doit rien exiger de ce qui a peut-être changé.
 */
export function MiseAJour() {
  const {
    needRefresh: [prete],
    updateServiceWorker,
  } = useRegisterSW()
  const saisie = useUneSaisieEstEnCours()
  const ecriture = useMutationState({ filters: { status: 'pending' } }).length > 0
  const raison = saisie ? pwa.saisieEnCours : ecriture ? pwa.ecritureEnAttente : null
  const dite = useAnnonce(prete ? pwa.prete : '')
  const idRaison = useId()
  return (
    <div className={prete ? 'fixed inset-x-0 bottom-0 z-[55] flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]' : undefined}>
      <div className={prete ? 'bloc flex w-full max-w-sm flex-col items-center gap-3 px-5 py-4 text-center' : undefined}>
        <output className={prete ? 'block' : 'sr-seul'}>{dite}</output>
        {prete && raison !== null && <p id={idRaison} className="text-note texte-doux">{raison}</p>}
        {prete && (
          <Button pause={raison !== null} aria-describedby={raison === null ? undefined : idRaison} onClick={() => void updateServiceWorker(true)}>
            {pwa.recharger}
          </Button>
        )}
      </div>
    </div>
  )
}
