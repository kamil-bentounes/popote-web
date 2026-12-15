import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { estRefus } from '../api/erreurs'
import { autreMembre, useDepartDuFoyer, useFoyer } from '../api/ressources/foyer'
import { useMoi } from '../api/ressources/moi'
import { compte as textes } from '../textes/compte'
import { Effet, GesteSensible } from './GesteSensible'

const seuleEntreTemps = (erreur: unknown) => (estRefus(erreur, 409, 'seule_dans_le_foyer') ? textes.seuleDansLeFoyer : undefined)

/**
 * « Quitter le foyer » (spec « Entrer », § 4.10) : la route n'y mène que s'il reste quelqu'un pour garder le foyer. Un `403 aucun_foyer`
 * dit que la personne en est déjà sortie (un départ dont la réponse s'est perdue, ou un retrait) : c'est fait aussi. Partie, la page mène à
 * `/sans-foyer`, puis oublie ce que le foyer avait fait lire, sauf `moi`, que `/sans-foyer` vient de relire.
 */
export function PageQuitter() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: moi } = useMoi()
  const { data: foyer } = useFoyer()
  const depart = useDepartDuFoyer()
  const autre = autreMembre(foyer)?.first_name ?? null

  async function quitte() {
    try {
      await depart.mutateAsync()
    } catch (erreur) {
      if (!estRefus(erreur, 403, 'aucun_foyer')) throw erreur
    }
    await navigate({ to: '/sans-foyer', replace: true })
    queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'moi' })
  }

  return (
    <GesteSensible
      titre={textes.quitterLeFoyer}
      retour="/compte/partir"
      effets={
        <>
          <Effet sens="perd" ligne={textes.tuNeVoisPlus} />
          <Effet sens="perd" ligne={textes.tesObjectifsEtRepas} />
          <Effet sens="change" ligne={textes.tonCompteReste} />
          <Effet sens="reste" ligne={textes.autreGardeTout(autre, moi.role === 'owner')} />
          <Effet sens="change" ligne={textes.autrePaieTout(autre)} />
        </>
      }
      maintiens={textes.maintiensPourQuitter}
      fait={textes.tuAsQuitteLeFoyer}
      agit={quitte}
      phrase={seuleEntreTemps}
    />
  )
}
