import { useEffect, useRef, useState } from 'react'
import { nouvelleLectureDeMesDonnees } from '../api/ressources/export'
import { phraseDErreur } from '../etats/phrase-erreur'
import { useAnnonce } from '../etats/useAnnonce'
import { compte as textes } from '../textes/compte'
import { Button } from '../ui/Button'
import { LinkButton } from '../ui/LinkButton'
import { telecharge } from './telechargement'
import { preuveRequise, usePreuveAuBesoin } from './usePreuveAuBesoin'

/**
 * « Télécharger mes données » (spec « Entrer », § 4.9) : le droit d'accès, en un fichier JSON. L'export demande une preuve récente : refusé
 * en chemin, « Prouve que c'est toi » paraît, et la preuve faite reprend seule la lecture où elle s'est arrêtée ; réussie ou en panne, elle
 * retire ce bloc, la preuve a servi, et le focus qu'il avait revient à ce bouton. Une lecture finie est oubliée : le téléchargement suivant
 * relit tout. Quitter la page arrête la lecture. Un bouton blanc dans « Mon compte », jaune sur « Sans foyer », un lien sur « Tu pars ? ».
 */
export function TelechargerMesDonnees({ variant = 'blanc', children = textes.telechargerMesDonnees }: { variant?: 'blanc' | 'jaune' | 'lien'; children?: string }) {
  const preuve = usePreuveAuBesoin(() => void telechargeMesDonnees())
  const [occupe, setOccupe] = useState(false)
  const [alerte, setAlerte] = useState<string>()
  const [note, setNote] = useState('')
  const annonce = useAnnonce(note)
  const lecture = useRef<ReturnType<typeof nouvelleLectureDeMesDonnees>>(undefined)
  const enCours = useRef<AbortController>(undefined)
  const bouton = useRef<HTMLButtonElement>(null)
  useEffect(() => () => enCours.current?.abort(), [])

  async function telechargeMesDonnees() {
    if (enCours.current) return
    const controle = new AbortController()
    enCours.current = controle
    setOccupe(true)
    setAlerte(undefined)
    setNote('')
    try {
      lecture.current ??= nouvelleLectureDeMesDonnees()
      telecharge(await lecture.current(controle.signal))
      lecture.current = undefined
      preuve.oublie(bouton.current)
      setNote(textes.donneesTelechargees)
    } catch (erreur) {
      if (controle.signal.aborted) return
      if (preuveRequise(erreur)) return preuve.demande()
      preuve.oublie(bouton.current)
      setAlerte(phraseDErreur(erreur).phrase)
    } finally {
      enCours.current = undefined
      setOccupe(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {variant === 'lien' ? (
        <LinkButton ref={bouton} aria-busy={occupe} className="self-center" onClick={() => void telechargeMesDonnees()}>
          {children}
        </LinkButton>
      ) : (
        <Button ref={bouton} variant={variant} busy={occupe} onClick={() => void telechargeMesDonnees()}>
          {children}
        </Button>
      )}
      {alerte && (
        <p role="alert" className="text-center text-erreur">
          {alerte}
        </p>
      )}
      <output className="mx-1 text-center text-note">{annonce}</output>
      {preuve.rendu}
    </div>
  )
}
