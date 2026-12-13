import { useEffect, useState } from 'react'

/**
 * L'heure du serveur, relue à chaque seconde qu'il change : son heure à la dernière lecture (`serverNow`, lue à `readAt` sur l'horloge
 * monotone) plus le temps écoulé depuis. L'horloge de l'appareil peut avoir des minutes d'écart, ou changer sans réseau : deux téléphones
 * doivent montrer le même reste, et un décompte ne saute pas (§ 11.3, § 19). Le tic est calé sur la seconde du serveur pour que le
 * décompte ne saute ni ne double un chiffre.
 */
export function useServerClock(serverNow: string, readAt: number): number {
  const [now, setNow] = useState(() => serverTime(serverNow, readAt))
  useEffect(() => {
    let tick: ReturnType<typeof setTimeout>
    const next = () => {
      const current = serverTime(serverNow, readAt)
      setNow(current)
      tick = setTimeout(next, 1_000 - (current % 1_000))
    }
    next()
    return () => clearTimeout(tick)
  }, [serverNow, readAt])
  return now
}

/** L'heure du serveur maintenant, d'après sa dernière lecture. */
export const serverTime = (serverNow: string, readAt: number) => Date.parse(serverNow) + performance.now() - readAt
