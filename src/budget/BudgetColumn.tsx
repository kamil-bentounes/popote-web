import type { ReactNode } from 'react'

/**
 * Sur PC (spec du monde Budget, § 14), l'écran ne s'étale pas : il garde une colonne de téléphone, centrée. Seuls l'écran Budget
 * et « Mon compte » s'élargissent, pour leurs dernières opérations en tableau. Sous 900 px, rien ne change.
 */
export function BudgetColumn({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={`relative z-10 min-[900px]:mx-auto min-[900px]:w-full ${wide ? 'min-[900px]:max-w-260' : 'min-[900px]:max-w-120'}`}>{children}</div>
}
