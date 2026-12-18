import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ErreurApi } from '../api/erreurs'
import { useMoi } from '../api/ressources/moi'
import { compte as textes } from '../textes/compte'
import { PreuveRecente } from './PreuveRecente'

type Preuve = { etat: 'demandee' | 'faite'; generation: number }

/** Le refus d'un geste sensible faute d'une preuve de moins de 5 minutes. */
export const preuveRequise = (erreur: unknown) => erreur instanceof ErreurApi && erreur.status === 403 && erreur.code === 'reauthentification_requise'

/**
 * La preuve demandée en chemin (spec « Entrer », § 5) : après un refus `preuveRequise`, `demande()` fait paraître « Prouve que c'est toi »,
 * avec la raison, et y met le focus. La preuve faite, `reprend` relance le geste s'il est donné (un téléchargement) ; sans lui, la personne
 * refait son geste (un geste rejoué après un code tapé n'aurait plus l'activation que Safari exige pour créer une clé). Une preuve faite puis
 * échue fait renaître un bouton neuf. Le geste repassé, réussi ou en panne, `oublie()` retire le bloc : il a servi. Repris seul, le geste
 * laisse le focus dans le bloc : `oublie(voisin)` le rend à `voisin` plutôt qu'à la page (spec Accessibilité § 18).
 */
export function usePreuveAuBesoin(reprend?: () => void) {
  const { data: moi } = useMoi()
  const [preuve, setPreuve] = useState<Preuve>()
  const bouton = useRef<HTMLButtonElement>(null)
  const raisonId = useId()

  /** Le focus va au bouton tout de suite, avant que la page ne bouge encore. */
  function demande() {
    flushSync(() => setPreuve((avant) => ({ etat: 'demandee', generation: (avant?.generation ?? 0) + (avant?.etat === 'faite' ? 1 : 0) })))
    bouton.current?.focus()
  }

  const rendu = preuve && (
    <>
      <p id={raisonId} className="mx-1 text-note">
        {reprend ? textes.preuvePuisReprise : textes.preuveDemandee}
      </p>
      <PreuveRecente
        key={preuve.generation}
        ref={bouton}
        email={moi.email}
        aria-describedby={raisonId}
        surPreuve={() => {
          setPreuve((avant) => avant && { ...avant, etat: 'faite' })
          reprend?.()
        }}
      />
    </>
  )
  /** Retiré sur-le-champ, le bloc lâche le focus qu'il avait (son bouton, ou la feuille du code qui descend encore) : tombé sur la page, il va à `voisin`. */
  function oublie(voisin?: HTMLElement | null) {
    flushSync(() => setPreuve(undefined))
    if (document.activeElement === document.body) voisin?.focus()
  }

  return { demande, oublie, rendu }
}
