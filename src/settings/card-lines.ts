import type { CardName, SettingsCards } from '../api/ressources/settings-state'
import { settings } from '../textes/settings'
import { applianceName, applianceRank } from './kitchen/appliance-names'

const textes = settings.states

const LISTED_APPLIANCES = 3

/**
 * « Four, plaques » : les appareils dans l'ordre de « Mes appareils », le premier seul avec sa majuscule. Au-delà de trois, les deux
 * premiers et le compte des autres : la ligne d'état reste une ligne.
 */
function appliancesLine(codes: readonly string[]): string {
  if (codes.length === 0) return textes.noAppliance
  const names = [...codes].sort((first, second) => applianceRank(first) - applianceRank(second)).map(applianceName)
  const [first = '', ...others] = names
  const written = [first, ...others.map((name) => name.toLocaleLowerCase('fr'))]
  if (written.length <= LISTED_APPLIANCES) return written.join(', ')
  return textes.appliancesAndOthers(written.slice(0, 2).join(', '), written.length - 2)
}

function goalsLine(goals: NonNullable<SettingsCards['goals']>): string {
  const { energy_kcal: energy, protein_g: protein, pending } = goals
  if (goals.state === 'to_set' || energy === null || protein === null) return textes.toSet
  return pending === null ? textes.goals(energy, protein) : textes.goalsPending(energy, protein)
}

function kitchenLine(kitchen: NonNullable<SettingsCards['kitchen']>): string {
  if (kitchen.state === 'to_set') return textes.toSet
  const appliances = appliancesLine(kitchen.appliances)
  return kitchen.supplement === null ? appliances : textes.kitchen(appliances, kitchen.supplement.name)
}

function popoteLine(popote: NonNullable<SettingsCards['popote']>): string {
  if (popote.state !== 'full') return textes.popote.remaining(popote.remaining_pct)
  // Coupée, ou sans cause nommée : se taire n'est pas atteindre une limite.
  return popote.blocking === null || popote.blocking === 'off' ? textes.popote.resting : textes.popote.full[popote.blocking]
}

function helpLine({ open_reports: open, fixed_unseen: fixed }: SettingsCards['help']): string {
  if (open > 0 && fixed > 0) return textes.help.both(textes.help.open(open), textes.help.fixed(fixed))
  if (open > 0) return textes.help.open(open)
  if (fixed > 0) return textes.help.fixed(fixed)
  return textes.help.fine
}

/** La ligne d'état de chaque carte (§ 4), écrite d'après ce que rend l'API ; une carte nulle n'en a pas. */
export function cardLines(cards: SettingsCards): Partial<Record<CardName, string>> {
  const { goals, notifications, kitchen, household, popote, help } = cards
  return {
    ...(goals !== null && { goals: goalsLine(goals) }),
    notifications: textes.notifications[notifications.state],
    ...(kitchen !== null && { kitchen: kitchenLine(kitchen) }),
    ...(household !== null && { household: textes.household[household.state] }),
    ...(popote !== null && { popote: popoteLine(popote) }),
    help: helpLine(help),
  }
}
