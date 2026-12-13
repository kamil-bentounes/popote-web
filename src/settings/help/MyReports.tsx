import { useInfiniteQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useId, useRef } from 'react'
import { bugReportsOptions, useMarkFixedSeen } from '../../api/ressources/bug-reports'
import { etats } from '../../textes/etats'
import { help } from '../../textes/help'
import { Button } from '../../ui/Button'
import { Coche } from '../../ui/icones'
import { hasFixedUnseen, statePhrase } from './report-state'

/**
 * « Mes signalements » (spec § 10.2), sous les tuiles : le plus récent en haut, page par page. Ouvrir la liste dit vus les bugs réparés,
 * une fois. `arrived` : le signalement qu'on vient d'envoyer, dont la ligne prend le focus. La liste lue sans attendre : un échec ne
 * retire pas les tuiles, d'où l'on signale encore.
 */
export function MyReports({ arrived }: { arrived: string | undefined }) {
  const titleId = useId()
  const { data, isError, refetch, isRefetching, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteQuery(bugReportsOptions)
  const markSeen = useMarkFixedSeen()
  const lines = data?.pages.flatMap((page) => page.items)
  const unseen = data !== undefined && hasFixedUnseen(data.pages)
  const marked = useRef(false)
  useEffect(() => {
    if (!unseen || marked.current) return
    marked.current = true
    markSeen.mutate()
  }, [unseen, markSeen])

  const arrivedLink = useRef<HTMLAnchorElement>(null)
  const arrivedShown = lines?.some((line) => line.id === arrived) ?? false
  useEffect(() => {
    if (arrivedShown) arrivedLink.current?.focus()
  }, [arrivedShown])

  return (
    <section aria-labelledby={titleId} className="bloc flex flex-col gap-2 px-3 pt-2.5 pb-3">
      <h2 id={titleId} className="titre text-titre-s">
        {help.mine.title}
      </h2>
      {isError && lines === undefined && (
        <div className="flex flex-col items-start gap-2">
          <p>{help.mine.readFailed}</p>
          <Button variant="blanc" size="petit" busy={isRefetching} onClick={() => void refetch()}>
            {etats.reessayer}
          </Button>
        </div>
      )}
      {lines?.length === 0 && (
        <p>
          <span className="font-extrabold">{help.mine.empty.title}</span> {help.mine.empty.text}
        </p>
      )}
      {lines !== undefined && lines.length > 0 && (
        <ul aria-labelledby={titleId} className="flex flex-col divide-y-[length:var(--trait-fin)] divide-filet">
          {lines.map((line) => (
            <li key={line.id}>
              <Link
                ref={line.id === arrived ? arrivedLink : undefined}
                // Déjà lue à l'arrivée, la ligne est désignée à la racine, qui pose le focus après l'écran ; lue ensuite, l'effet l'y pose.
                data-focus-arrivee={line.id === arrived ? '' : undefined}
                to="/reglages/aide/$id"
                params={{ id: line.id }}
                className="flex min-h-(--cible) items-center gap-2 py-1.5 no-underline"
              >
                <span className="flex min-w-0 flex-auto flex-col">
                  {line.text_start !== null && <span className="truncate font-extrabold">{line.text_start}</span>}
                  <small className="text-note text-gris">{statePhrase(line, line.text_start === null)}</small>
                </span>
                {line.state === 'fixed' && <Coche className="shrink-0 text-menthe" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {hasNextPage && (
        <Button variant="blanc" size="petit" className="self-start" busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {help.mine.older}
        </Button>
      )}
    </section>
  )
}
