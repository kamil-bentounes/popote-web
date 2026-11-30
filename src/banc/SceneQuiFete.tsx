import { useState } from 'react'
import { Bubble } from '../ui/Bubble'
import { Button } from '../ui/Button'
import { Confetti } from '../ui/Confetti'
import { Enter } from '../ui/Enter'
import { Ground } from '../ui/Ground'
import { LinkButton } from '../ui/LinkButton'
import { Pot } from '../ui/Pot'
import { Sun } from '../ui/Sun'

/**
 * La scène « Touche le bouton : confettis et joie » de `reference.html` : le soleil, le sol, la marmite, sa bulle, un titre et le bouton, qui
 * arrivent l'un après l'autre ; le bouton fête (la marmite saute de joie, les confettis partent de 160 × 240 px), « Rejouer l'entrée » remonte
 * les éléments (la légende « Touche le bouton… » est celle du cas : la référence la réunit au lien dans une seule `<small>`). Le texte et le bouton sont posés sur le sol, jamais sur le dégradé du soleil.
 */
export function SceneQuiFete() {
  const [entrees, setEntrees] = useState(0)
  const [fetes, setFetes] = useState(0)
  const [etat, setEtat] = useState<'repos' | 'joie'>('repos')
  return (
    <>
      <div className="scene" data-decor="fete">
        <Sun />
        <Ground className="top-[190px]" />
        <Pot etat={etat} onJoieFinie={() => setEtat('repos')} className="absolute left-[22px] top-[40px] h-[130px] w-[130px]" />
        <Enter key={`bulle-${entrees}`} rang={1} className="absolute left-[160px] top-[62px]"><Bubble>Bonsoir !</Bubble></Enter>
        <div className="absolute inset-x-[18px] top-[214px] flex flex-col gap-3">
          <Enter key={`titre-${entrees}`} rang={2} as="span" className="titre text-titre-s">Ce soir, c’est lasagnes.</Enter>
          <Enter key={`bouton-${entrees}`} rang={3}>
            <Button onClick={() => { setFetes(fetes + 1); setEtat('joie') }}>Je l’ai mangé</Button>
          </Enter>
        </div>
        <Confetti declencheur={fetes} origine={{ x: 160, y: 240 }} />
      </div>
      <small><LinkButton onClick={() => setEntrees(entrees + 1)}>Rejouer l’entrée</LinkButton></small>
    </>
  )
}
