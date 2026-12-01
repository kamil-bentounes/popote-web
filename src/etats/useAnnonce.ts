import { useEffect, useState } from 'react'

/**
 * La phrase à dire dans une région `status`, rendue seulement après le montage : une région posée avec son texte déjà dedans n'est
 * pas annoncée de façon fiable, il faut qu'elle existe vide d'abord. À mettre dans le `<output>` (ou `role="status"`) de l'écran.
 */
export function useAnnonce(phrase: string): string {
  const [dite, setDite] = useState('')
  // oxlint-disable-next-line react/set-state-in-effect -- synchroniser une région `status` (technologie d'assistance), pas dériver un état
  useEffect(() => setDite(phrase), [phrase])
  return dite
}
