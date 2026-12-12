import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { estRefus } from '../api/erreurs'
import { useMoi, useSuppressionDuCompte } from '../api/ressources/moi'
import { oublieLaCle } from '../entrer/empreinte'
import { compte as textes } from '../textes/compte'
import { annonceLAdieu } from './adieu'
import { Effet, GesteSensible } from './GesteSensible'

/** Les données et les sessions sont parties dans les deux cas : `503 suppression_incomplete` dit seulement qu'Auth finira seul. */
async function suppressionFaite(appel: Promise<void>): Promise<void> {
  try {
    await appel
  } catch (erreur) {
    if (!estRefus(erreur, 503, 'suppression_incomplete')) throw erreur
  }
}

/**
 * « Supprimer ton compte » (spec « Entrer », § 4.10). Dans un foyer, on y vient de « Tu pars ? », et le retour y mène. Le compte supprimé,
 * l'appareil oublie sa clé, la page part vers `/adieu`, puis le cache se vide (vidé sous la page encore montée, il la ferait relire ses
 * données, sans session).
 */
export function PageSupprimer() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: moi } = useMoi()
  const suppression = useSuppressionDuCompte()

  async function supprime() {
    await suppressionFaite(suppression.mutateAsync())
    oublieLaCle()
    annonceLAdieu()
    await navigate({ to: '/adieu', replace: true })
    queryClient.clear()
  }

  return (
    <GesteSensible
      titre={textes.supprimerTonCompte}
      retour={moi.household === null ? '/compte' : '/compte/partir'}
      effets={
        <>
          <Effet sens="perd" ligne={textes.tesDonnees} />
          <Effet sens="perd" ligne={textes.tesCharges} />
          {moi.household !== null && (
            <>
              <Effet sens="perd" ligne={textes.siTuEsSeule} />
              <Effet sens="reste" ligne={textes.sinonLAutre} />
            </>
          )}
        </>
      }
      maintiens={textes.maintiensPourSupprimer}
      fait={textes.supprime}
      agit={supprime}
    />
  )
}
