import { useState } from 'react'
import { CodeCells, type EtatDuCode } from '../ui/CodeCells'

export const CODE_JUSTE = '482913'

/** Des cases qui jugent ce qu'on tape, comme l'écran du code : le bon code est juste, tout autre est faux, et corriger rend la main. */
export function CodeQuiJuge() {
  const [etat, setEtat] = useState<EtatDuCode>('saisie')
  return <CodeCells label="Ton code" etat={etat} onChange={() => setEtat('saisie')} onComplete={(code) => setEtat(code === CODE_JUSTE ? 'juste' : 'faux')} />
}
