import { useMutationState } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useId, useRef, useSyncExternalStore } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useAnnonce } from '../etats/useAnnonce'
import { pwa } from '../textes/pwa'
import { Button } from '../ui/Button'
import { keepCheckingForNewVersion, type Takeover } from './new-version'
import { useUneSaisieEstEnCours } from './saisie-en-cours'

/**
 * La mise à jour de l'appli. Le service worker est inscrit ici, par un module (jamais par un `<script>` en ligne, que la CSP refuse).
 *
 * Quand un nouveau service worker a pris la main sur cette page (`takeover`, suivi dès le démarrage), elle tourne sur l'ancienne
 * version : elle se recharge seule, tout de suite si rien n'est en cours. Sinon, une phrase le dit dans une région `status` présente dès
 * le premier rendu, avec « Recharger » qui attend (`pause`, il reste focalisable) tant qu'une saisie est modifiée (`useSaisieEnCours`)
 * ou qu'une écriture n'est pas partie (`pending` : une écriture suspendue hors ligne l'est aussi) : recharger les perdrait. Finies,
 * la page se recharge seule, une fois. (Une saisie d'un AUTRE onglet n'est pas vue d'ici : le compteur est propre à chaque onglet.)
 *
 * Un nouveau service worker qui ATTEND (`needRefresh`, quand il ne prend plus la main seul) montre le même bandeau, et « Recharger » lui
 * dit de la prendre. Le plugin ne recharge jamais de lui-même (`onNeedReload`) : il ignorerait une saisie en cours.
 * Ni Motion ni `Enter` : ce bandeau ne doit rien exiger de ce qui a peut-être changé.
 */
export function MiseAJour({ takeover, recharge = () => window.location.reload() }: { takeover: Takeover; recharge?: () => void }) {
  const saisie = useUneSaisieEstEnCours()
  const ecriture = useMutationState({ filters: { status: 'pending' } }).length > 0
  const raison = saisie ? pwa.saisieEnCours : ecriture ? pwa.ecritureEnAttente : null
  const retenu = raison !== null
  const outdated = useSyncExternalStore(takeover.subscribe, takeover.happened, () => false)
  const reloadRequested = useRef(false)
  const recharger = useEffectEvent(recharge)
  useEffect(() => {
    if (outdated && !retenu && !reloadRequested.current) {
      reloadRequested.current = true
      recharger()
    }
  }, [outdated, retenu])
  const {
    needRefresh: [waiting],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedReload: () => undefined,
    onRegisteredSW: (_url, registration) => {
      if (registration) keepCheckingForNewVersion(registration)
    },
  })
  const prete = waiting || (outdated && retenu)
  const dite = useAnnonce(prete ? pwa.prete : '')
  const idRaison = useId()
  return (
    <div className={prete ? 'fixed inset-x-0 bottom-0 z-[55] flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]' : undefined}>
      <div className={prete ? 'bloc flex w-full max-w-sm flex-col items-center gap-3 px-5 py-4 text-center' : undefined}>
        <output className={prete ? 'block' : 'sr-seul'}>{dite}</output>
        {prete && raison !== null && <p id={idRaison} className="text-note texte-doux">{raison}</p>}
        {prete && (
          <Button pause={raison !== null} aria-describedby={raison === null ? undefined : idRaison} onClick={() => void updateServiceWorker()}>
            {pwa.recharger}
          </Button>
        )}
      </div>
    </div>
  )
}
