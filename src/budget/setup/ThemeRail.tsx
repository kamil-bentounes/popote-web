import type { CatalogTheme } from '../../api/ressources/budget-setup'
import { budgetSetup as texts } from '../../textes/budget-setup'
import { classes } from '../../ui/classes'

// Les dessins des sept thèmes (maquette, `#rail`), par numéro : un repère, le nom du thème vient du catalogue de l'API.
const ICONS: Record<number, readonly string[]> = {
  1: ['M4 11l8-7 8 7v9H4z', 'M10 20v-6h4v6'],
  2: ['M7.5 5a2.5 2.5 0 110 5 2.5 2.5 0 010-5z', 'M16.5 14a2.5 2.5 0 110 5 2.5 2.5 0 010-5z', 'M18 6L6 18'],
  3: ['M3 17v-4.5l2.5-5.5h13l2.5 5.5V17z', 'M3 12.5h18M7 17v2M17 17v2'],
  4: ['M6 3v6a2 2 0 004 0V3M8 11v10', 'M16.5 21V3c-2 2-3 5-3 9h3'],
  5: ['M20 12a8 8 0 11-2.5-5.8M20 4v4.5h-4.5'],
  6: ['M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z'],
  7: ['M12 4a8 8 0 110 16 8 8 0 010-16z', 'M9 10v.5M15 10v.5M8.5 14a4 4 0 007 0'],
}

/**
 * La rangée des thèmes (spec du monde Budget, § 5.2) : un thème passé est vert, celui qu'on regarde est jaune. Un thème passé, ou
 * celui où le brouillon en est, se touche pour y revenir ; un thème à venir ne se touche pas : on y arrive par la carte.
 */
export function ThemeRail({
  themes,
  current,
  shown,
  onShow,
}: {
  themes: readonly CatalogTheme[]
  /** Le thème où en est le brouillon ; `null` : les sept sont passés. */
  current: number | null
  /** Le thème montré ; `null` : aucun (les oublis, le récapitulatif). */
  shown: number | null
  onShow: (theme: number) => void
}) {
  return (
    <ol aria-label={texts.themes.name} className="flex justify-between gap-1.5">
      {themes.map(({ number, label }) => {
        const done = current === null || number < current
        const reachable = done || number === current
        const look = classes(
          'grid size-11 place-items-center rounded-[15px] border-[length:var(--trait)] border-encre',
          number === shown ? '-translate-y-0.5 bg-jaune shadow-dur-petit' : done ? 'bg-menthe-pale' : 'bg-papier',
        )
        const content = (
          <>
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5.5 fill-none stroke-encre stroke-[2.4] [stroke-linecap:round] [stroke-linejoin:round]">
              {(ICONS[number] ?? []).map((path) => (
                <path key={path} d={path} />
              ))}
            </svg>
            <span className="sr-seul">
              {label}
              {reachable && `, ${done ? texts.themes.done : texts.themes.current}`}
            </span>
          </>
        )
        return (
          <li key={number}>
            {reachable ? (
              <button type="button" aria-current={number === shown ? 'step' : undefined} onClick={() => onShow(number)} className={classes('lien p-0', look)}>
                {content}
              </button>
            ) : (
              <span className={look}>{content}</span>
            )}
          </li>
        )
      })}
    </ol>
  )
}
