import type { RetainedThing, RetentionItem } from '../../api/ressources/data-retention'
import { settings } from '../../textes/settings'

const textes = settings.data

type Agreement = (typeof textes.things)[RetainedThing]['agreement']

export interface RetentionRow {
  thing: RetainedThing
  name: string
  duration: string
  onDeletion: string
}

function describeDuration({ unit, value }: RetentionItem['duration'], agreement: Agreement): string | null {
  switch (unit) {
    case 'until_account_deletion':
      return textes.untilAccountDeletion
    case 'while_household_exists':
      return textes.whileHouseholdExists
    case 'until_read_end':
      return textes.untilReadEnd(agreement)
    case 'days':
      return value === null ? null : textes.days(value)
    case 'months':
      return value === null ? null : textes.months(value)
    case 'until_closed_plus_days':
      if (value === null) return null
      return value === 0 ? textes.untilClosed : textes.afterClosure(value)
    default:
      return null
  }
}

function describeDeletion(item: RetentionItem, agreement: Agreement): string | null {
  switch (item.on_account_deletion) {
    case 'erased_now':
      return textes.erasedNow(agreement, item.in_backups_days)
    case 'anonymised':
      return textes.anonymised(agreement)
    case 'stays_with_household':
      return textes.staysWithHousehold(agreement)
    case 'not_applicable':
      return textes.notApplicable
    default:
      return null
  }
}

/**
 * Une chose gardée, en phrases, à partir des seuls codes de l'API. `null` pour un code que l'écran ne sait pas encore dire (l'API peut en
 * apprendre avant lui) : la ligne est laissée de côté plutôt que mal dite.
 */
export function describeRetention(item: RetentionItem): RetentionRow | null {
  if (!Object.hasOwn(textes.things, item.thing)) return null
  const { name, agreement } = textes.things[item.thing]
  const duration = describeDuration(item.duration, agreement)
  const onDeletion = describeDeletion(item, agreement)
  return duration === null || onDeletion === null ? null : { thing: item.thing, name, duration, onDeletion }
}
