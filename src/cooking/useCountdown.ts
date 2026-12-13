import { useEffect, useRef, useState } from 'react'
import { DUREES } from '../ui/mouvement'

const FROM = 3

/**
 * Le décompte 3, 2, 1 de « C'est parti ! » (§ 10.4) : un chiffre toutes les 850 ms, puis `onDone`, une fois. Un second départ pendant
 * le décompte ne le relance pas ; quitter l'écran l'arrête.
 */
export function useCountdown(onDone: () => void) {
  const [count, setCount] = useState<number | null>(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })
  useEffect(() => {
    if (count === null) return
    const timer = setTimeout(() => {
      setCount(count > 1 ? count - 1 : null)
      if (count === 1) done.current()
    }, DUREES.decompte)
    return () => clearTimeout(timer)
  }, [count])
  return { count, begin: () => setCount((current) => current ?? FROM) }
}
