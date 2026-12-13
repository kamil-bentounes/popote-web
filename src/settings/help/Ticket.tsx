import { useId, type ReactNode } from 'react'
import { help } from '../../textes/help'

export function TicketRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-1.5">
      <dt className="text-note text-gris">{term}</dt>
      <dd className="font-extrabold break-words whitespace-pre-wrap">{children}</dd>
    </div>
  )
}

/** Le ticket d'un signalement, ligne à ligne : ce qui part au récapitulatif, ce qui est parti au détail. `after` se pose sous les lignes. */
export function Ticket({ children, after }: { children: ReactNode; after?: ReactNode }) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className="bloc flex flex-col px-3 pt-2.5 pb-3">
      <h2 id={titleId} className="titre border-b-[3px] border-dashed border-encre pb-1.5 text-titre-s">
        {help.recap.ticket}
      </h2>
      <dl className="flex flex-col divide-y-[length:var(--trait-fin)] divide-filet">{children}</dl>
      {after}
    </section>
  )
}
