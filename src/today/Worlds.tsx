import { Link, type LinkProps } from '@tanstack/react-router'
import * as m from 'motion/react-m'
import { useState, type ComponentType } from 'react'
import type { Today } from '../api/ressources/today'
import { tilePhrase } from '../budget/phrases'
import { today as texts } from '../textes/today'
import { classes } from '../ui/classes'
import { Calendrier, Casserole, Euro, Frigo } from '../ui/icones'
import { variantesAgitation, variantesChangement } from '../ui/mouvement'
import { useMouvementReduit } from '../ui/useMouvementReduit'
import { fridgePhrase, kitchenPhrase, weekPhrase } from './worlds'

interface Tile {
  name: string
  phrase: string
  to: LinkProps['to']
  Icon: ComponentType<{ className?: string }>
  tone: string
  highlight?: boolean
}

// La Semaine est bleue dans le prototype (#CFE0FF), une teinte que le système n'a pas : elle prend la pâle la plus proche, le lilas
// (QUESTION posée à la session de design). La tuile Cuisiner mise en avant prend le rose vif du système.
const tilesOf = (state: Today): Tile[] => {
  const { kitchen } = state.worlds
  const highlight = kitchen.state === 'new_session' && kitchen.highlight
  return [
    { name: texts.worlds.week.name, phrase: weekPhrase(state.worlds.week, state.day), to: '/semaine', Icon: Calendrier, tone: 'bg-lilas-pale' },
    { name: texts.worlds.fridge.name, phrase: fridgePhrase(state.worlds.fridge), to: '/frigo', Icon: Frigo, tone: 'bg-menthe-pale' },
    { name: texts.worlds.budget.name, phrase: tilePhrase(state.worlds.budget), to: '/budget', Icon: Euro, tone: 'bg-jaune-pale' },
    { name: texts.worlds.kitchen.name, phrase: kitchenPhrase(kitchen, state.day), to: '/cuisiner', Icon: Casserole, tone: highlight ? 'bg-rose' : 'bg-rose-pale', highlight },
  ]
}

const TILE =
  'min-h-32 rounded-bloc border-[length:var(--trait)] border-encre shadow-dur focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre focus-visible:shadow-[var(--shadow-dur),0_0_0_11px_var(--color-jaune)]'

/**
 * Les quatre tuiles (spec, § 4.5) : chacune mène à l'écran de son monde et dit son état en une phrase, que le front écrit à partir de
 * P1. Une seule est mise en avant, et seulement Cuisiner. Avant la réponse, quatre formes vides, sans texte (§ 8).
 */
export function WorldsView({ state }: { state: Today | undefined }) {
  if (state === undefined) {
    return (
      <div data-worlds aria-hidden="true" className="grid grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className="squelette h-32 rounded-bloc" />
        ))}
      </div>
    )
  }
  return (
    <div data-worlds className="grid grid-cols-2 gap-3">
      {tilesOf(state).map((tile) => (
        <TileLink key={tile.name} tile={tile} />
      ))}
    </div>
  )
}

function TileLink({ tile: { name, phrase, to, Icon, tone, highlight = false } }: { tile: Tile }) {
  return (
    <Link
      to={to}
      data-highlight={highlight ? '' : undefined}
      className={classes(TILE, tone, 'relative flex flex-col justify-end gap-0.5 px-3.5 pt-15 pb-3 text-encre no-underline inset-shadow-reflet')}
    >
      <TileIcon Icon={Icon} highlight={highlight} />
      <span className="titre text-titre-s leading-none">{name}</span>
      <span className="sr-seul">{texts.worlds.separator}</span>
      <TilePhrase phrase={phrase} />
    </Link>
  )
}

/** La phrase de la tuile rebondit quand une écriture la change (spec, § 11), pas à l'arrivée de l'écran. */
function TilePhrase({ phrase }: { phrase: string }) {
  const reduced = useMouvementReduit()
  const [first, setFirst] = useState<string | null>(phrase)
  if (first !== null && phrase !== first) setFirst(null)
  return (
    <m.span key={phrase} className="block origin-left text-note leading-[1.2] font-extrabold wrap-break-word hyphens-auto" {...variantesChangement(first === null, reduced)}>
      {phrase}
    </m.span>
  )
}

function TileIcon({ Icon, highlight }: { Icon: Tile['Icon']; highlight: boolean }) {
  const reduced = useMouvementReduit()
  const box = classes('absolute top-3 right-3 grid size-11 place-items-center rounded-petit border-[length:var(--trait)] border-encre', highlight ? 'bg-jaune' : 'bg-papier')
  const icon = <Icon className="size-6 stroke-[2.5]" />
  if (!highlight) return <span className={box}>{icon}</span>
  return (
    <m.span className={box} {...variantesAgitation(reduced)}>
      {icon}
    </m.span>
  )
}
