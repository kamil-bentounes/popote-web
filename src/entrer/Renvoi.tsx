import { useCompteARebours } from '../etats/compte-a-rebours'
import { entrer as textes } from '../textes/entrer'
import { Button } from '../ui/Button'
import { Enter } from '../ui/Enter'
import { LinkButton } from '../ui/LinkButton'

interface Props {
  /** Les secondes avant qu'un nouveau code puisse partir. */
  apresS: number
  /** La demande de code en cours : remonté, le bouton reprend son décompte au lieu de repartir de `apresS`. */
  depuis: object
  /** Après un code refusé : le bouton jaune plein, au lieu du lien. */
  jaune: boolean
  occupe: boolean
  renvoie: () => void
}

/** « Recevoir un nouveau code » (spec « Entrer », § 4.2) : en pause (`aria-disabled`, il garde le focus) tant que le décompte court. */
export function Renvoi({ apresS, depuis, jaune, occupe, renvoie }: Props) {
  const restant = useCompteARebours(apresS, depuis)
  const attend = restant > 0
  const libelle = attend ? textes.nouveauCodeDans(restant) : textes.nouveauCode
  return (
    <Enter rang={4} className="flex justify-center">
      {jaune ? (
        <Button variant="jaune" pause={attend} busy={occupe} onClick={renvoie} className="w-full">
          {libelle}
        </Button>
      ) : (
        <LinkButton aria-disabled={attend || occupe || undefined} onClick={() => !attend && !occupe && renvoie()}>
          {libelle}
        </LinkButton>
      )}
    </Enter>
  )
}
