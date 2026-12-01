import { reseau } from '../textes/reseau'
import { useEnLigne } from './reseau'
import { useAnnonce } from './useAnnonce'

/**
 * Ce que l'on voit de la perte de réseau : une région `status` présente dès le premier rendu et vide tant que le réseau est là, qui
 * reçoit la phrase après le montage (c'est ce qui la fait annoncer) et la perd au retour. Aucun bouton : rien à faire, Popote reprend
 * seule (les lectures se mettent en pause, les écritures attendent et repartent avec la même clé d'idempotence). Ni Motion ni `Enter`.
 */
export function ContenuReseau({ enLigne }: { enLigne: boolean }) {
  const dite = useAnnonce(enLigne ? '' : reseau.horsLigne)
  return (
    <output className="block">
      {dite !== '' && <span className="block border-b-[length:var(--trait)] border-encre bg-jaune-pale px-4 py-2 text-center text-note">{dite}</span>}
    </output>
  )
}

/** Le bandeau, branché sur l'état du réseau du navigateur. */
export function BandeauReseau() {
  return <ContenuReseau enLigne={useEnLigne()} />
}
