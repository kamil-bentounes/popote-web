import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { today as texts } from '../textes/today'
import { Micro } from '../ui/icones'
import { Pot } from '../ui/Pot'
import { useWideScreen } from '../ui/useWideScreen'
import { PopoteColumn } from './PopoteColumn'
import { PopoteSheet } from './PopoteSheet'
import { VoiceMode } from './VoiceMode'

/** Ce qui avait le focus chez Popote quand la largeur a passé le seuil. */
type Place = 'conversation' | 'microphone'

/**
 * Parler à Popote, sous chaque écran connecté. Sur un téléphone, la barre « Parle-moi, ou écris » (spec § 4.6), fixée en bas : la
 * barre ouvre la feuille de Popote, le micro le mode vocal (§ 7). Deux boutons voisins, jamais l'un dans l'autre, pour deux actions
 * au clavier. Sur PC (§ 9), la colonne de Popote, toujours ouverte, avec son micro ; le mode vocal y occupe la colonne. La
 * conversation vit dans la coque, au-dessus : un tour continue la feuille, la colonne et le mode vocal fermés ou remplacés. La coque
 * réserve leur place à côté du contenu (`POPOTE_CLEARANCE`).
 *
 * La largeur qui passe le seuil remplace la barre et sa feuille par la colonne, ou l'inverse ; le focus qui était chez Popote suit :
 * d'un micro à l'autre, de la barre ou de la feuille au champ de la colonne, de la colonne à la barre. Le mode vocal ouvert reste
 * le même.
 */
export function TalkBar() {
  const wide = useWideScreen()
  const [popoteOpen, setPopoteOpen] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [wideSeen, setWideSeen] = useState(wide)
  const bar = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const microphone = useRef<HTMLButtonElement>(null)
  const handOver = useRef<Place | null>(null)

  // La feuille n'existe pas sur PC : elle ne se rouvre pas d'elle-même quand l'écran redevient étroit.
  if (wideSeen !== wide) {
    setWideSeen(wide)
    setPopoteOpen(false)
  }

  // Le côté qui part note où était le focus : React détache son ref avant de retirer ses nœuds du document. Son micro est celui
  // que le ref tenait quand le côté est arrivé (les enfants s'attachent avant leur parent).
  const leaving = useCallback((side: HTMLElement | null) => {
    if (side === null) return
    const sideMicrophone = microphone.current
    return () => {
      const focused = document.activeElement
      if (focused !== null && side.contains(focused)) handOver.current = focused === sideMicrophone ? 'microphone' : 'conversation'
    }
  }, [])
  useLayoutEffect(() => {
    const place = handOver.current
    handOver.current = null
    if (place === 'microphone') microphone.current?.focus()
    else if (place === 'conversation') (wide ? field : bar).current?.focus()
  }, [wide])

  const microphoneButton = (
    <button
      ref={microphone}
      type="button"
      aria-label={texts.talkBar.microphone}
      onClick={() => setVoiceOpen(true)}
      className="grid size-12.5 shrink-0 cursor-pointer place-items-center rounded-pastille border-[length:var(--trait)] border-encre bg-ciel p-0 text-papier shadow-dur-petit focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre"
    >
      <Micro className="size-6.5" />
    </button>
  )
  return (
    <>
      {wide ? (
        <PopoteColumn ref={leaving} fieldRef={field} microphone={microphoneButton} />
      ) : (
        <div ref={leaving} className="contents">
          <div className="bloc fixed inset-x-3.5 bottom-[calc(--spacing(3.5)+env(safe-area-inset-bottom))] z-20 mx-auto flex h-16.5 max-w-140 items-center gap-2.5 pr-2 pl-1.5">
            <button
              ref={bar}
              type="button"
              onClick={() => setPopoteOpen(true)}
              className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-petit border-0 bg-transparent p-0 text-left text-tampon text-gris focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-encre"
            >
              <Pot etat="repos" className="size-13.5 shrink-0" />
              <span className="truncate">{texts.talkBar.prompt}</span>
            </button>
            {microphoneButton}
          </div>
          <PopoteSheet open={popoteOpen} onClose={() => setPopoteOpen(false)} />
        </div>
      )}
      {voiceOpen && (
        <VoiceMode
          onClose={() => {
            setVoiceOpen(false)
            // Le focus revient au micro qui l'a ouvert, que le navigateur le rende à la fermeture du dialogue ou non.
            microphone.current?.focus()
          }}
          onWrite={() => {
            if (!wide) {
              setVoiceOpen(false)
              setPopoteOpen(true)
              return
            }
            // Le mode vocal est un dialogue modal : le champ de la colonne ne prend le focus qu'une fois le dialogue parti.
            flushSync(() => setVoiceOpen(false))
            field.current?.focus()
          }}
        />
      )}
    </>
  )
}
