import { Link } from '@tanstack/react-router'
import type { ComponentType } from 'react'
import { settings as textes } from '../textes/settings'
import { classes } from '../ui/classes'
import { Bell, CookingPot, Fleche, Help, House, Sparkle, Target } from '../ui/icones'

type Card = {
  to: '/reglages/objectifs' | '/reglages/notifications' | '/reglages/cuisine' | '/reglages/foyer' | '/reglages/popote' | '/reglages/aide'
  name: string
  Icon: ComponentType<{ className?: string }>
  tone: `carte-reglage--${'rose' | 'jaune' | 'menthe' | 'ciel' | 'lilas' | 'papier'}`
  /** Ouverte sans foyer (spec § 3) : ce qu'elle règle est à la personne, pas au foyer. */
  withoutHousehold: boolean
}

// L'ordre et les couleurs du § 4. « Notre foyer » est bleu ciel : le système n'a pas de bleu pâle, son ciel clair en tient lieu.
const CARDS: readonly Card[] = [
  { to: '/reglages/objectifs', name: textes.cards.goals, Icon: Target, tone: 'carte-reglage--rose', withoutHousehold: false },
  { to: '/reglages/notifications', name: textes.cards.notifications, Icon: Bell, tone: 'carte-reglage--jaune', withoutHousehold: true },
  { to: '/reglages/cuisine', name: textes.cards.kitchen, Icon: CookingPot, tone: 'carte-reglage--menthe', withoutHousehold: false },
  { to: '/reglages/foyer', name: textes.cards.household, Icon: House, tone: 'carte-reglage--ciel', withoutHousehold: false },
  { to: '/reglages/popote', name: textes.cards.popote, Icon: Sparkle, tone: 'carte-reglage--lilas', withoutHousehold: false },
  { to: '/reglages/aide', name: textes.cards.help, Icon: Help, tone: 'carte-reglage--papier', withoutHousehold: true },
]

const LINES = [
  { to: '/compte', name: textes.lines.account },
  { to: '/reglages/donnees', name: textes.lines.data },
  { to: '/reglages/a-propos', name: textes.lines.about },
] as const

/**
 * Les sujets des réglages : les six cartes, puis « Mon compte », « Mes données » et « À propos ». Sans foyer, les cartes du foyer sont absentes.
 * En grand sur la page des réglages ; `compact`, en colonne à gauche du sujet ouvert sur un grand écran, le sujet ouvert en couleur.
 */
export function SettingsTopics({ inHousehold, compact = false }: { inHousehold: boolean; compact?: boolean }) {
  return (
    <nav aria-label={textes.title} className="flex flex-col gap-3">
      <ul aria-label={textes.topics} className={classes('cartes-reglages', compact && 'cartes-reglages--compactes')}>
        {CARDS.filter((card) => inHousehold || card.withoutHousehold).map(({ to, name, Icon, tone }) => (
          <li key={to}>
            <Link to={to} className={classes('carte-reglage', tone)}>
              <span className="carte-reglage-signe">
                <Icon />
              </span>
              {name}
            </Link>
          </li>
        ))}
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
