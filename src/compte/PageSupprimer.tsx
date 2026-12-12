import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ErreurApi } from '../api/erreurs'
import { useMoi, useSuppressionDuCompte } from '../api/ressources/moi'
import { oublieLaCle } from '../entrer/empreinte'
import { phraseDErreur } from '../etats/phrase-erreur'
import { compte as textes } from '../textes/compte'
import { EffectList, EffectRow, type Sens } from '../ui/EffectRow'
import { Enter } from '../ui/Enter'
import { HoldButton } from '../ui/HoldButton'
import { Retour } from '../ui/icones'
import { Screen } from '../ui/Screen'
import { annonceLAdieu } from './adieu'
import { PreuveRecente } from './PreuveRecente'

const refus = (erreur: unknown, statut: number, code: string) => erreur instanceof ErreurApi && erreur.status === statut && erreur.code === code

/** Les données et les sessions sont parties dans les deux cas : `503 suppression_incomplete` dit seulement qu'Auth finira seul. */
async function suppressionFaite(appel: Promise<void>): Promise<void> {
  try {
    await appel
  } catch (erreur) {
    if (!refus(erreur, 503, 'suppression_incomplete')) throw erreur
  }
}

type Preuve = { faite: boolean; expiree: boolean; generation: number }

/**
 * « Supprimer ton compte » (spec « Entrer », § 4.10) : ce qui part, la preuve, puis le bouton à maintenir, en pause tant que la preuve n'est
 * pas faite, et pendant la suppression (il reste armé après un maintien : deux maintiens feraient deux suppressions). Une preuve expirée
 * entre-temps (`403 reauthentification_requise`) se redemande et prend le focus. Le compte supprimé, l'appareil oublie sa clé, la page part
 * vers `/adieu`, puis le cache se vide (vidé sous la page encore montée, il la ferait relire ses données, sans session).
 */
export function PageSupprimer() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: moi } = useMoi()
  const suppression = useSuppressionDuCompte()
  const [preuve, setPreuve] = useState<Preuve>({ faite: false, expiree: false, generation: 0 })
  const [alerte, setAlerte] = useState<string>()
  // Met le bouton en pause, ce qui seul empêche un second maintien. Posé dans le geste même, et non lu de la mutation : une panne immédiate
  // rendrait « en cours » et « échoué » dans le même rendu, et le bouton resterait sur « Supprimé ». Jamais levé après une réussite.
  const [enCours, setEnCours] = useState(false)
  const boutonDePreuve = useRef<HTMLButtonElement>(null)
  const expireeId = useId()

  function redemandeLaPreuve() {
    flushSync(() => setPreuve((avant) => ({ faite: false, expiree: true, generation: avant.generation + 1 })))
    boutonDePreuve.current?.focus()
  }

  async function supprime() {
    setEnCours(true)
    setAlerte(undefined)
    try {
      await suppressionFaite(suppression.mutateAsync())
    } catch (erreur) {
      setEnCours(false)
      if (refus(erreur, 403, 'reauthentification_requise')) redemandeLaPreuve()
      else setAlerte(phraseDErreur(erreur).phrase)
      return
    }
    oublieLaCle()
    annonceLAdieu()
    await navigate({ to: '/adieu', replace: true })
    queryClient.clear()
  }

  return (
    <Screen className="min-h-dvh px-4.5 pt-11.5 pb-10">
      <div className="mx-auto flex max-w-130 flex-col gap-3">
        <Enter rang={0}>
          <Link to="/compte" aria-label={textes.retour} className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]">
            <Retour />
          </Link>
        </Enter>
        <Enter rang={1}>
          <h1 className="titre mt-3 text-titre-m">{textes.supprimerTonCompte}</h1>
        </Enter>
        <Enter rang={2}>
          <EffectList>
            <Effet sens="perd" ligne={textes.tesDonnees} />
            <Effet sens="perd" ligne={textes.tesCharges} />
            {moi.household !== null && (
              <>
                <Effet sens="perd" ligne={textes.siTuEsSeule} />
                <Effet sens="reste" ligne={textes.sinonLAutre} />
              </>
            )}
          </EffectList>
        </Enter>
        <Enter rang={3} className="flex flex-col gap-2">
          {preuve.expiree && (
            <p id={expireeId} className="mx-1 text-note">
              {textes.preuveExpiree}
            </p>
          )}
          <PreuveRecente
            key={preuve.generation}
            ref={boutonDePreuve}
            email={moi.email}
            aria-describedby={preuve.expiree ? expireeId : undefined}
            surPreuve={() => setPreuve((avant) => ({ ...avant, faite: true, expiree: false }))}
          />
        </Enter>
        <Enter rang={4} className="flex flex-col gap-2">
          <HoldButton
            label={textes.maintiensPourSupprimer}
            doneLabel={textes.supprime}
            preuveFaite={preuve.faite && !enCours}
            onHold={() => void supprime()}
          />
          <p className="text-center text-note text-gris">{textes.gardeLeDoigt}</p>
          {alerte && (
            <p role="alert" className="text-center text-erreur">
              {alerte}
            </p>
          )}
        </Enter>
        <Enter rang={5} className="mt-2 flex flex-col items-center">
          <Link to="/compte" className="lien">
            {textes.finalementJeReste}
          </Link>
        </Enter>
      </div>
    </Screen>
  )
}

/** Une ligne d'effet : le début, le mot en gras, la fin. */
function Effet({ sens, ligne: [debut, gras, fin] }: { sens: Sens; ligne: readonly [string, string, string] }) {
  return (
    <EffectRow sens={sens}>
      {debut}
      <b>{gras}</b>
      {fin}
    </EffectRow>
  )
}
