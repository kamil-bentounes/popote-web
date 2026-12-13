import type { QueryKey } from '@tanstack/react-query'
import type { LinkProps } from '@tanstack/react-router'
import type { Segment } from '../api/ressources/assistant'
import { foyerOptions } from '../api/ressources/foyer'
import { myGoalsOptions } from '../api/ressources/goals'
import { placementOptions } from '../api/ressources/kitchen'
import { fillMealsOptions } from '../api/ressources/placement'
import { pushSettingsOptions } from '../api/ressources/push'
import { settingsStateOptions } from '../api/ressources/settings-state'

/*
 * La charge d'un bloc `reglage` (`popote-api`, `ia/gabarits_reglage.py`, `SettingContent`), relue comme celle d'un récapitulatif :
 * une action hors de la liste fermée (spec Foyer § 9.4) ou un récapitulatif mal formé, et le bloc n'est pas montré. Le serveur écrit
 * d'après l'action typée qu'il garde : le front n'en lit que le genre, pour l'écran de « Modifier » et ce qu'il faut relire après.
 */

export type SettingKind = 'set_goals' | 'set_notification_subject' | 'set_meals_to_fill' | 'set_color'

export interface Setting {
  kind: SettingKind
  summary: Segment[]
}

interface Effect {
  /** L'écran où ce réglage se fait à la main. */
  screen: NonNullable<LinkProps['to']>
  /** Ce que la validation change, hors du fil et de l'accueil. */
  written: readonly QueryKey[]
}

const EFFECTS: Readonly<Record<SettingKind, Effect>> = {
  set_goals: { screen: '/reglages/objectifs', written: [myGoalsOptions.queryKey] },
  set_notification_subject: { screen: '/reglages/notifications', written: [pushSettingsOptions.queryKey] },
  set_meals_to_fill: { screen: '/reglages/cuisine', written: [placementOptions.queryKey, fillMealsOptions.queryKey] },
  // Le préfixe `['foyer']` : l'écran du foyer et l'en-tête des réglages montrent les couleurs.
  set_color: { screen: '/reglages/foyer', written: [foyerOptions.queryKey] },
}

export function readSetting(content: unknown): Setting | null {
  const kind = field(field(content, 'action'), 'kind')
  const summary = field(content, 'summary')
  if (typeof kind !== 'string' || !Object.hasOwn(EFFECTS, kind)) return null
  if (!Array.isArray(summary) || summary.length === 0 || !summary.every(isSegment)) return null
  return { kind: kind as SettingKind, summary }
}

/** Ce qu'emporte la validation d'un réglage : l'état des cartes des réglages change avec chacun. */
export function effectOf(kind: SettingKind): Effect {
  const { screen, written } = EFFECTS[kind]
  return { screen, written: [...written, settingsStateOptions.queryKey] }
}

const field = (value: unknown, name: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined)

const isSegment = (value: unknown): value is Segment => (field(value, 't') === 'txt' || field(value, 't') === 'gras') && typeof field(value, 'v') === 'string'
