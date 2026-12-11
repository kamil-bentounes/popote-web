import { entrer as textes } from '../textes/entrer'
import { Bubble } from '../ui/Bubble'

interface Props {
  /** L'empreinte vient d'être annulée ou refusée. */
  refusee: boolean
  /** Ce que la bulle dit le reste du temps ; sans lui, pas de bulle. */
  sinon?: string
}

/**
 * La bulle de la marmite quand l'empreinte est annulée ou refusée (« Pas grave… », spec « Entrer », § 4.1) : jamais une alerte. Sa voix est
 * une région `status` montée vide, qui se vide à chaque essai (`refusee` retombe) : un second refus s'annonce comme le premier. La bulle
 * visible est alors cachée des lecteurs d'écran, qui entendraient la phrase deux fois.
 */
export function BulleDeLEmpreinte({ refusee, sinon }: Props) {
  const texte = refusee ? textes.empreintePasGrave : sinon
  return (
    <>
      {texte !== undefined && (
        <Bubble aria-hidden={refusee || undefined} className="absolute -top-11 left-2">
          {texte}
        </Bubble>
      )}
      <output className="sr-seul">{refusee ? textes.empreintePasGrave : ''}</output>
    </>
  )
}
