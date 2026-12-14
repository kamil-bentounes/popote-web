import type { ReactNode, Ref } from 'react'
import { StrongPhrase } from '../budget/StrongPhrase'
import { today as texts } from '../textes/today'

/**
 * Le cadre d'un bloc du fil. Il prend le focus quand une écriture finie a désactivé ou retiré le bouton qui l'avait (`useBlockActions`) :
 * le focus reste dans la feuille, sur ce qui vient de changer.
 */
export function BlockFrame({ ref, children }: { ref?: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div ref={ref} data-block tabIndex={-1} className="flex flex-col gap-2.5">
      {children}
    </div>
  )
}

/** Un bloc que l'écran ne sait pas lire (charge mal formée, genre inconnu) : il le dit, sans rien laisser valider. */
export function UnreadableBlock() {
  return (
    <BlockFrame>
      <p>
        <StrongPhrase phrase={texts.popote.recap.unreadable} />
      </p>
    </BlockFrame>
  )
}
