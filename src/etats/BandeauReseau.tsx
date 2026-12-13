import { reseau } from '../textes/reseau'
import { useEnLigne } from './reseau'
import { useAnnonce } from './useAnnonce'

const { coupe, suite, alarme } = reseau.enCuisine

/**
 * Ce que l'on voit de la perte de réseau : une région `status` présente dès le premier rendu et vide tant que le réseau est là, qui
 * reçoit la phrase après le montage (c'est ce qui la fait annoncer) et la perd au retour. Aucun bouton : rien à faire, Popote reprend
 * seule (les lectures se mettent en pause, les écritures attendent et repartent avec la même clé d'idempotence). Ni Motion ni `Enter`.
 * L'écran de cuisine continue sans réseau (spec du monde Cuisiner, § 19) : le bandeau y dit ce qui marche encore (`enCuisine`).
 */
export function ContenuReseau({ enLigne, enCuisine = false }: { enLigne: boolean; enCuisine?: boolean }) {
  const dite = useAnnonce(enLigne ? '' : enCuisine ? coupe + suite + alarme : reseau.horsLigne)
  return (
    <output className="block">
      {dite !== '' && (
        <span className="block border-b-[length:var(--trait)] border-encre bg-jaune-pale px-4 py-2 text-center text-note">
          {enCuisine ? (
            <>
              <strong>{coupe}</strong>
              {suite}
              <strong>{alarme}</strong>
            </>
          ) : (
            dite
          )}
        </span>
      )}
    </output>
  )
}

/** Le bandeau, branché sur l'état du réseau du navigateur. */
export function BandeauReseau({ enCuisine = false }: { enCuisine?: boolean }) {
  return <ContenuReseau enLigne={useEnLigne()} enCuisine={enCuisine} />
}
