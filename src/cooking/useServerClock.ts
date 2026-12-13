import { useEffect, useState } from 'react'

/**
 * L'heure du serveur, relue à chaque seconde qu'il change : l'horloge de l'appareil peut avoir des minutes d'écart, et deux téléphones
 * doivent montrer le même reste (§ 11.3). Le tic est calé sur la seconde du serveur pour que le décompte ne saute ni ne double un chiffre.
 */
export function useServerClock(offsetMs: number): number {
  const [now, setNow] = useState(() => Date.now() + offsetMs)
  useEffect(() => {
    let tick: ReturnType<typeof setTimeout>
    const next = () => {
      const serverNow = Date.now() + offsetMs
      setNow(serverNow)
      tick = setTimeout(next, 1_000 - (serverNow % 1_000))
    }
    next()
    return () => clearTimeout(tick)
  }, [offsetMs])
  return now
}
