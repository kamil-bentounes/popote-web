import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Le titre d'une feuille qui avance d'étape en étape à la même place (le rattrapage, « Manger en plus ») : il prend le focus à chaque
 * nouvelle étape (`id`), pour qu'un lecteur d'écran la lise.
 */
export function StepHeading({ id, children }: { id: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => ref.current?.focus(), [id])
  return (
    <h3 ref={ref} tabIndex={-1} className="text-texte outline-none">
      {children}
    </h3>
  )
}
