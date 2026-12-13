import type { Ref } from 'react'
import { classes } from '../../ui/classes'

/**
 * La carte qu'on glisse (§ 5.2), sous le pointeur : `useCardDrag` la déplace sans rendu. Le lecteur d'écran l'ignore, la bulle dit
 * déjà où elle va ; elle ne reçoit pas le pointeur, pour que le lâcher trouve le repas visé sous elle. Portée au doigt (`lifted`), elle
 * se pose au-dessus de lui, qui la cacherait.
 */
export function CarriedCard({ name, lifted, ref }: { name: string; lifted: boolean; ref: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} data-carried aria-hidden="true" className="pointer-events-none fixed top-0 left-0 z-30">
      <span className={classes('flex -translate-x-1/2 -rotate-3 items-center gap-2 rounded-petit border-[length:var(--trait)] border-encre bg-papier py-1.5 pr-3 pl-1.5 font-extrabold whitespace-nowrap shadow-dur', lifted ? '-translate-y-full' : '-translate-y-1/2')}>
        <span className="grid size-10 place-items-center rounded-petit border-2 border-encre bg-jaune-pale">{name.charAt(0).toUpperCase()}</span>
        {name}
      </span>
    </div>
  )
}
