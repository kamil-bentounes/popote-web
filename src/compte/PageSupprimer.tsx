import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { estRefus } from '../api/erreurs'
import { autreMembre, useFoyer } from '../api/ressources/foyer'
import { useInvitations } from '../api/ressources/invitations'
import { useMoi, useSuppressionDuCompte } from '../api/ressources/moi'
import { forgetEveryKitchen } from '../cooking/kept-kitchen'
import { oublieLaCle } from '../entrer/empreinte'
import { oublieLaSession } from '../etats/session-vue'
import { compte as textes } from '../textes/compte'
import { annonceLAdieu } from './adieu'
import { Effet, GesteSensible } from './GesteSensible'

/**
 * Cet essai a-t-il supprimé le compte ? `503 suppression_incomplete` : oui, les données et les sessions sont parties, Auth finira seul.
 * `401 compte_supprime` : un essai d'avant l'a fait, sa réponse s'est perdue ; la page n'a plus de session, et `suitLaSession` mène
 * à la porte, qui le dit.
 */
async function supprimeParCetEssai(appel: Promise<void>): Promise<boolean> {
  try {
    await appel
    return true
  } catch (erreur) {
    if (estRefus(erreur, 503, 'suppression_incomplete')) return true
    if (estRefus(erreur, 401, 'compte_supprime')) return false
    throw erreur
  }
}

/**
 * Ce que devient le foyer (spec « Entrer », § 4.10) : l'autre le garde, en devient responsable si elle ne l'est pas déjà, et en est
 * prévenue par mail ; seule, il disparaît, et l'invitation qui attend encore avec lui.
 */
function EffetsSurLeFoyer({ responsable }: { responsable: boolean }) {
  const { data: foyer } = useFoyer()
  const autre = autreMembre(foyer)
  if (autre === undefined) return <EffetsDuFoyerSeul />
  return (
    <>
      <Effet sens="reste" ligne={textes.autreGarde(autre.first_name)} />
      <Effet sens="change" ligne={textes.autrePaie(autre.first_name, responsable)} />
      <Effet sens="change" ligne={textes.autreRecoitUnMail(autre.first_name)} />
    </>
  )
}

function EffetsDuFoyerSeul() {
  const { data: invitations } = useInvitations()
  const uneInvitationAttend = invitations.some(({ status }) => status === 'sent' || status === 'opened')
  return (
    <>
      <Effet sens="perd" ligne={textes.leFoyerDisparait} />
      {uneInvitationAttend && <Effet sens="perd" ligne={textes.lInvitationSEteint} />}
    </>
  )
}

/**
 * « Supprimer ton compte » (spec « Entrer », § 4.10). Dans un foyer, on y vient de « Tu pars ? », et le retour y mène. Le compte supprimé,
 * l'appareil oublie sa clé et sa cuisine gardée, la page part vers `/adieu`, puis le cache se vide (vidé sous la page encore montée, il
 * la ferait relire ses données, sans session).
 */
export function PageSupprimer() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: moi } = useMoi()
  const suppression = useSuppressionDuCompte()

  async function supprime() {
    if (!(await supprimeParCetEssai(suppression.mutateAsync()))) return
    oublieLaCle()
    oublieLaSession('supprime')
    await forgetEveryKitchen()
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
          {moi.household !== null && <EffetsSurLeFoyer responsable={moi.role === 'owner'} />}
        </>
      }
      maintiens={textes.maintiensPourSupprimer}
      fait={textes.supprime}
      agit={supprime}
    />
  )
}
