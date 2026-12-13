import type { MouseEvent } from 'react'

/**
 * Une étape franchie, la suivante se pose à la même place : le second clic d'un double appui (`detail` 2) tomberait sur elle. Il ne
 * répond pas ; le clavier (`detail` 0) et un appui simple, si.
 */
export const singleTap = (action: () => void) => (event: MouseEvent) => {
  if (event.detail < 2) action()
}
