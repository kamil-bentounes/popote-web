import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { estRefus } from '../api/erreurs'
import { foyerOptions, useRetraitDuMembre, type MembreDuFoyer } from '../api/ressources/foyer'
import { Effet, GesteSensible } from '../compte/GesteSensible'
import { foyer as textes } from '../textes/foyer'
import { Avatar } from '../ui/Avatar'
import { initiale } from '../ui/initiale'
import { memberTone } from '../ui/memberTone'

/**
 * « Retirer {Prénom} du foyer ? » (spec « Entrer », § 4.10) : le responsable retire l'autre personne. La route n'y mène que lui, et que pour
 * elle. Un `404 membre_introuvable` dit qu'elle n'y est déjà plus (un retrait dont la réponse s'est perdue, ou elle est partie) : c'est
 * fait aussi. Retirée, le foyer se relit avant d'y revenir (sa place est libre), la bulle le dit, et le reste se relira : son budget a changé.
 */
export function PageRetirer({ membre }: { membre: MembreDuFoyer }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const retrait = useRetraitDuMembre()
  const prenom = membre.first_name

  async function retire() {
    try {
      await retrait.mutateAsync(membre.id)
    } catch (erreur) {
      if (!estRefus(erreur, 404, 'membre_introuvable')) throw erreur
    }
    queryClient.removeQueries({ queryKey: foyerOptions.queryKey })
    void queryClient.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'moi' })
    await navigate({ to: '/foyer', replace: true, state: { removedMember: { firstName: prenom } } })
  }

  return (
    <GesteSensible
      titre={textes.retirerDuFoyerTitre(prenom)}
      sousTitre={textes.elleEstDeconnectee}
      illustration={prenom && <Avatar name={prenom} letter={initiale(prenom)} tone={memberTone(membre.color_slot)} aria-hidden="true" className="size-21.5 flex-none text-[40px]" />}
      retour="/foyer"
      renonce={{ texte: textes.annuler, vers: '/foyer' }}
      effets={
        <>
          <Effet sens="perd" ligne={textes.elleNeVoitPlus} />
          <Effet sens="change" ligne={textes.elleGarde30Jours} />
          <Effet sens="reste" ligne={textes.tuGardesTout} />
          <Effet sens="change" ligne={textes.sesChargesPerso} />
        </>
      }
      maintiens={textes.maintiensPourRetirer(prenom)}
      fait={textes.estRetiree(prenom)}
      agit={retire}
    />
  )
}
