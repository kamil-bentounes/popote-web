import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import type { Today } from '../api/ressources/today'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'
import { Gauge } from '../ui/Gauge'
import { DUREES } from '../ui/mouvement'
import { useMouvementReduit } from '../ui/useMouvementReduit'

type Journey = Today['journey']
type Measure = (typeof texts.journey)['energy' | 'protein']

/**
 * La journée (spec, § 4.4) : l'énergie et les protéines notées aujourd'hui, chacune sur son objectif. Sans objectifs, une bande les
 * remplace et mène à leur réglage (§ 4.7). Avant la réponse de P1, deux formes vides, sans texte (§ 8). Le détail d'un jour dit en plus
 * ce qui manque de protéines (`showsProteinLeft`) ; l'accueil le dit dans sa bulle, après « Mangé ».
 */
export function JourneyView({ journey, showsProteinLeft = false }: { journey: Journey | undefined; showsProteinLeft?: boolean }) {
  if (journey === undefined) {
    return (
      <div data-journey aria-hidden="true" className="grid grid-cols-2 gap-3.5">
        <span className="squelette h-12" />
        <span className="squelette h-12" />
      </div>
    )
  }
  const { energy, protein } = journey
  if (!journey.goals_set || energy.goal === null || protein.goal === null) return <NoGoals />
  return (
    <div data-journey className="grid grid-cols-2 gap-3.5">
      <MeasureGauge words={texts.journey.energy} value={energy.value} goal={energy.goal} tone={energy.value > energy.goal ? 'trop' : 'tomate'} />
      <MeasureGauge
        words={texts.journey.protein}
        value={protein.value}
        goal={protein.goal}
        tone="ciel"
        left={showsProteinLeft && protein.value < protein.goal ? texts.journey.protein.left(Math.ceil(protein.goal - protein.value)) : null}
      />
    </div>
  )
}

/** Sans objectifs, pas de jauge : l'invitation à les régler (l'accueil, le jour, le bilan). */
export function NoGoals() {
  return (
    <div data-journey className="bloc flex items-center gap-3 py-2.25 pr-3 pl-3.5">
      <p className="min-w-0 flex-auto">
        <StrongPhrase phrase={texts.journey.noGoals} />
      </p>
      <Link to="/reglages/objectifs" className="bouton bouton--jaune bouton--petit shrink-0">
        {texts.journey.setGoals}
      </Link>
    </div>
  )
}

const easeOut = (progress: number) => 1 - (1 - progress) ** 3

/**
 * Le chiffre qui défile de l'ancienne valeur à la nouvelle, au rythme du remplissage de la jauge (§ 5.1) ; la première valeur
 * s'affiche telle quelle. En mouvement réduit, il saute à la valeur.
 */
function useRollingNumber(target: number): number {
  const reduced = useMouvementReduit()
  const [shown, setShown] = useState(target)
  const current = useRef(target)
  useEffect(() => {
    if (reduced) {
      current.current = target
      return
    }
    // Même sans écart, une image passe : elle rattrape une valeur changée pendant le mouvement réduit.
    const from = current.current
    const start = performance.now()
    const step = (now: number) => {
      const progress = Math.min((now - start) / DUREES.jauge, 1)
      current.current = progress === 1 ? target : Math.round(from + (target - from) * easeOut(progress))
      setShown(current.current)
      if (progress < 1) animation.frame = requestAnimationFrame(step)
    }
    const animation = { frame: requestAnimationFrame(step) }
    return () => cancelAnimationFrame(animation.frame)
  }, [target, reduced])
  return reduced ? target : shown
}

/** Le chiffre visible est déjà dans le nom de la jauge, que le lecteur d'écran lit : il n'est dit qu'une fois. */
function MeasureGauge({ words, value, goal, tone, left = null }: { words: Measure; value: number; goal: number; tone: 'tomate' | 'ciel' | 'trop'; left?: string | null }) {
  const rolling = useRollingNumber(value)
  return (
    <div className="min-w-0">
      <p aria-hidden="true" className="mx-0.5 mb-1 flex items-baseline justify-between gap-2 text-note">
        <span>{words.name}</span>
        <span className="titre font-semibold whitespace-nowrap">{words.value(rolling, goal)}</span>
      </p>
      <Gauge name={words.label(value, goal)} value={(value / goal) * 100} tone={tone} />
      {left !== null && <p className="mx-0.5 mt-1 text-note">{left}</p>}
    </div>
  )
}
