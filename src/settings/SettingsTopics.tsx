import { Link } from '@tanstack/react-router'
import type { ComponentType } from 'react'
import { useSettingsState, type CardName, type SettingsState } from '../api/ressources/settings-state'
import { settings as textes } from '../textes/settings'
import { classes } from '../ui/classes'
import { Bell, Casserole, Fleche, Help, House, Sparkle, Target } from '../ui/icones'
import { cardLines } from './card-lines'

type Card = {
  id: CardName
  to: '/reglages/objectifs' | '/reglages/notifications' | '/reglages/cuisine' | '/reglages/foyer' | '/reglages/popote' | '/reglages/aide'
  name: string
  Icon: ComponentType<{ className?: string }>
  tone: `carte-reglage--${'rose' | 'jaune' | 'menthe' | 'ciel' | 'lilas' | 'papier'}`
  /** Ouverte sans foyer (spec § 3) : ce qu'elle règle est à la personne, pas au foyer. */
  withoutHousehold: boolean
}

// L'ordre et les couleurs du § 4. « Notre foyer » est bleu ciel : le système n'a pas de bleu pâle, son ciel clair en tient lieu.
const CARDS: readonly Card[] = [
  { id: 'goals', to: '/reglages/objectifs', name: textes.cards.goals, Icon: Target, tone: 'carte-reglage--rose', withoutHousehold: false },
  { id: 'notifications', to: '/reglages/notifications', name: textes.cards.notifications, Icon: Bell, tone: 'carte-reglage--jaune', withoutHousehold: true },
  { id: 'kitchen', to: '/reglages/cuisine', name: textes.cards.kitchen, Icon: Casserole, tone: 'carte-reglage--menthe', withoutHousehold: false },
  { id: 'household', to: '/reglages/foyer', name: textes.cards.household, Icon: House, tone: 'carte-reglage--ciel', withoutHousehold: false },
  { id: 'popote', to: '/reglages/popote', name: textes.cards.popote, Icon: Sparkle, tone: 'carte-reglage--lilas', withoutHousehold: false },
  { id: 'help', to: '/reglages/aide', name: textes.cards.help, Icon: Help, tone: 'carte-reglage--papier', withoutHousehold: true },
]

const LINES = [
  { to: '/compte', name: textes.lines.account },
  { to: '/reglages/donnees', name: textes.lines.data },
  { to: '/reglages/a-propos', name: textes.lines.about },
] as const

/** Le point d'une carte : jaune « À régler », vert tant qu'un bug réparé n'a pas été vu. La ligne d'état le dit déjà en mots. */
function dotOf(id: CardName, dots: SettingsState['dots']): 'jaune' | 'vert' | undefined {
  if (dots.to_set.includes(id)) return 'jaune'
  if (dots.green.includes(id)) return 'vert'
  return undefined
}

/**
 * Les sujets des réglages : les six cartes, puis « Mon compte », « Mes données » et « À propos ». Sans foyer, les cartes du foyer sont absentes.
 * Chaque carte dit son état en une ligne et porte son point (R1) ; sans état lu (pas encore, ou illisible), ni ligne ni point, et les
 * cartes restent. En grand sur la page des réglages ; `compact`, en colonne à gauche du sujet ouvert sur un grand écran, le sujet ouvert
 * en couleur.
 */
export function SettingsTopics({ inHousehold, compact = false }: { inHousehold: boolean; compact?: boolean }) {
  const state = useSettingsState()
  const lines = state === undefined ? {} : cardLines(state.cards)
  return (
    <nav aria-label={textes.title} className="flex flex-col gap-3">
      <ul aria-label={textes.topics} className={classes('cartes-reglages', compact && 'cartes-reglages--compactes')}>
        {CARDS.filter((card) => inHousehold || card.withoutHousehold).map(({ id, to, name, Icon, tone }) => {
          const line = lines[id]
          const dot = state === undefined ? undefined : dotOf(id, state.dots)
          return (
            <li key={to}>
              <Link to={to} className={classes('carte-reglage', tone)}>
                <span className="carte-reglage-signe">
                  <Icon />
                </span>
                {name}
                {line !== undefined && (
                  <>
                    {' '}
                    <span className="carte-reglage-etat">{line}</span>
                  </>
                )}
                {dot !== undefined && <span aria-hidden="true" className={`carte-reglage-point carte-reglage-point--${dot}`} />}
              </Link>
            </li>
          )
        })}
      </ul>
      <ul aria-label={textes.more} className="bloc liens-reglages">
        {LINES.map(({ to, name }) => (
          <li key={to}>
            <Link to={to}>
              {name}
              <Fleche />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
