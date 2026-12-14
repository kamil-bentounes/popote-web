import { useId, type ReactNode, type Ref } from 'react'
import { classes } from '../../ui/classes'
import { Retour } from '../../ui/icones'

interface Disclosure {
  open: boolean
  onToggle: () => void
  /** Le bouton de la ligne, où revient le focus quand ce qu'elle ouvre se referme. */
  opener?: Ref<HTMLButtonElement>
}

interface SettingRowProps {
  name: string
  summary?: ReactNode
  /** Ce que la ligne ouvre ; sans lui, elle dit seulement. */
  disclosure?: Disclosure
  /** Ce qu'elle montre ouverte. */
  panel?: ReactNode
  /** Ce qui reste sous la ligne, ouverte ou non : ce qu'elle attend, ce qui a échoué. */
  children?: ReactNode
  /** La ligne elle-même, où va le focus quand une écriture finie a emporté le bouton qui l'a lancée. */
  ref?: Ref<HTMLLIElement>
}

/**
 * Une ligne de la liste des réglages (spec du monde Budget, § 12 ; capture 49) : son titre, ce qu'elle dit en petit dessous et, si
 * elle s'ouvre, le chevron au bout. Le bouton ne porte que le titre, pour que son nom soit ce qu'il montre ; le résumé le décrit, et
 * toute la ligne l'actionne (`.tete-reglage`).
 */
export function SettingRow({ name, summary, disclosure, panel, children, ref }: SettingRowProps) {
  const nameId = useId()
  const summaryId = useId()
  const panelId = useId()
  const open = disclosure?.open === true
  return (
    <li ref={ref} tabIndex={ref === undefined ? undefined : -1} aria-labelledby={nameId} className="flex flex-col gap-2 py-1.5 focus-visible:outline-none">
      {disclosure === undefined ? (
        <div>
          <h2 id={nameId} className="text-texte leading-tight font-extrabold">
            {name}
          </h2>
          {summary !== undefined && <div className="text-note font-semibold">{summary}</div>}
        </div>
      ) : (
        <div className="tete-reglage">
          <div className="flex min-w-0 flex-auto flex-col">
            <h2 id={nameId} className="text-texte leading-tight font-extrabold">
              <button
                ref={disclosure.opener}
                type="button"
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                aria-describedby={summary === undefined ? undefined : summaryId}
                onClick={disclosure.onToggle}
                className="ligne-reglage"
              >
                {name}
              </button>
            </h2>
            {summary !== undefined && (
              <div id={summaryId} className="text-note font-semibold">
                {summary}
              </div>
            )}
          </div>
          <Retour className={classes('size-4.5 shrink-0 text-gris', open ? '-rotate-90' : 'rotate-180')} />
        </div>
      )}
      {open && (
        <div id={panelId} className="flex flex-col gap-2">
          {panel}
        </div>
      )}
      {children}
    </li>
  )
}
