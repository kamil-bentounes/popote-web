import { Link } from '@tanstack/react-router'
import { useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { estRefus } from '../api/erreurs'
import { useMoi } from '../api/ressources/moi'
import { phraseDErreur } from '../etats/phrase-erreur'
import { compte as textes } from '../textes/compte'
import { EffectList, EffectRow, type Sens } from '../ui/EffectRow'
import { Enter } from '../ui/Enter'
import { HoldButton } from '../ui/HoldButton'
import { Retour } from '../ui/icones'
import { Screen } from '../ui/Screen'
import { PreuveRecente } from './PreuveRecente'

type Preuve = { faite: boolean; expiree: boolean; generation: number }

interface GesteSensibleProps {
  titre: string
  /** Sous le titre, ce qui arrive en plus des lignes d'effet. */
  sousTitre?: string
  /** À droite du titre : la personne que le geste vise. */
  illustration?: ReactNode
  retour: '/compte' | '/compte/partir' | '/foyer'
  /** Le lien qui renonce au geste ; « Finalement, je reste », vers « Mon compte », par défaut. */
  renonce?: { texte: string; vers: '/compte' | '/foyer' }
  /** Les lignes d'effet (`Effet`) : ce que le geste retire, garde, change. */
  effets: ReactNode
  maintiens: string
  fait: string
  /** Le geste. Il rejette sa panne ; réussi, il quitte la page lui-même. */
  agit: () => Promise<void>
  /** La phrase d'une panne propre au geste ; sinon, la phrase commune. */
  phrase?: (erreur: unknown) => string | undefined
}

/**
 * L'écran d'un geste sans retour (supprimer son compte, quitter le foyer, retirer l'autre ; spec « Entrer », § 4.10) : ce qui change, la
 * preuve, puis le bouton à maintenir, en pause tant que la preuve n'est pas faite, et pendant le geste (il reste armé après un maintien :
 * deux maintiens feraient deux demandes). Une preuve expirée entre-temps (`403 reauthentification_requise`) se redemande et prend le focus.
 */
export function GesteSensible({
  titre,
  sousTitre,
  illustration,
  retour,
  renonce = { texte: textes.finalementJeReste, vers: '/compte' },
  effets,
  maintiens,
  fait,
  agit,
  phrase,
}: GesteSensibleProps) {
  const { data: moi } = useMoi()
  const [preuve, setPreuve] = useState<Preuve>({ faite: false, expiree: false, generation: 0 })
  const [alerte, setAlerte] = useState<string>()
  // Met le bouton en pause, ce qui seul empêche un second maintien. Posé dans le geste même, et non lu de la mutation : une panne immédiate
  // rendrait « en cours » et « échoué » dans le même rendu, et le bouton resterait sur son état final. Jamais levé après une réussite.
  const [enCours, setEnCours] = useState(false)
  const boutonDePreuve = useRef<HTMLButtonElement>(null)
  const expireeId = useId()

  function redemandeLaPreuve() {
    flushSync(() => setPreuve((avant) => ({ faite: false, expiree: true, generation: avant.generation + 1 })))
    boutonDePreuve.current?.focus()
  }

  async function lance() {
    setEnCours(true)
    setAlerte(undefined)
    try {
      await agit()
    } catch (erreur) {
      setEnCours(false)
      if (estRefus(erreur, 403, 'reauthentification_requise')) redemandeLaPreuve()
      else setAlerte(phrase?.(erreur) ?? phraseDErreur(erreur).phrase)
    }
  }

  return (
    <Screen className="min-h-dvh px-4.5 pt-11.5 pb-10">
      <div className="mx-auto flex max-w-130 flex-col gap-3">
        <Enter rang={0}>
          <Link to={retour} activeOptions={{ exact: true }} aria-label={textes.retourEnArriere} className="bouton bouton--blanc bouton--petit size-11.5 p-0 text-[22px]">
            <Retour />
          </Link>
        </Enter>
        <Enter rang={1} className="mt-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h1 className="titre text-titre-m">{titre}</h1>
            {illustration}
          </div>
          {sousTitre && <p className="text-gris">{sousTitre}</p>}
        </Enter>
        <Enter rang={2}>
          <EffectList>{effets}</EffectList>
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
          <HoldButton label={maintiens} doneLabel={fait} preuveFaite={preuve.faite} occupe={enCours} onHold={() => void lance()} />
          <p className="text-center text-note text-gris">{textes.gardeLeDoigt}</p>
          {alerte && (
            <p role="alert" className="text-center text-erreur">
              {alerte}
            </p>
          )}
        </Enter>
        <Enter rang={5} className="mt-2 flex flex-col items-center">
          <Link to={renonce.vers} activeOptions={{ exact: true }} className="lien">
            {renonce.texte}
          </Link>
        </Enter>
      </div>
    </Screen>
  )
}

/** Une ligne d'effet : le début, le mot en gras, la fin. */
export function Effet({ sens, ligne: [debut, gras, fin] }: { sens: Sens; ligne: readonly [string, string, string] }) {
  return (
    <EffectRow sens={sens}>
      {debut}
      <b>{gras}</b>
      {fin}
    </EffectRow>
  )
}
