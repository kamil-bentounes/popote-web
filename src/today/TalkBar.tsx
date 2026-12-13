import { useRef, useState, type ReactNode } from 'react'
import { today as texts } from '../textes/today'
import { Micro } from '../ui/icones'
import { classes } from '../ui/classes'
import { Pot } from '../ui/Pot'
import { PopoteSheet } from './PopoteSheet'
import { VoiceMode } from './VoiceMode'

/**
 * La barre « Parle-moi, ou écris » (spec § 4.6), fixée en bas de l'écran : la barre ouvre la feuille de Popote, le micro le mode
 * vocal (§ 7). Deux boutons voisins, jamais l'un dans l'autre, pour deux actions au clavier. La conversation vit dans la coque,
 * au-dessus de la feuille et du mode vocal : un tour continue l'un et l'autre fermés. La coque réserve sa hauteur sous le contenu
 * (`TALK_BAR_CLEARANCE`). Un écran qui écoute autrement (la cuisine, « maintenir pour parler ») pose la barre lui-même avec son
 * `microphone` ; `null` : aucun micro.
 */
export function TalkBar({ microphone }: { microphone?: ReactNode }) {
  const [popoteOpen, setPopoteOpen] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const microphoneButton = useRef<HTMLButtonElement>(null)
  return (
    <>
      <div className="bloc fixed inset-x-3.5 bottom-[calc(--spacing(3.5)+env(safe-area-inset-bottom))] z-20 mx-auto flex h-16.5 max-w-140 items-center gap-2.5 pr-2 pl-1.5">
        <button
          type="button"
          onClick={() => setPopoteOpen(true)}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-petit border-0 bg-transparent p-0 text-left text-tampon text-gris focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-encre"
        >
          <Pot etat="repos" className="size-13.5 shrink-0" />
          <span className="truncate">{texts.talkBar.prompt}</span>
        </button>
        {microphone === undefined ? (
          <button
            ref={microphoneButton}
            type="button"
            aria-label={texts.talkBar.microphone}
            onClick={() => setVoiceOpen(true)}
            className={classes(MICROPHONE, 'bg-ciel')}
          >
            <Micro className="size-6.5" />
          </button>
        ) : (
          microphone
        )}
      </div>
      <PopoteSheet open={popoteOpen} onClose={() => setPopoteOpen(false)} />
      {voiceOpen && (
        <VoiceMode
          onClose={() => {
            setVoiceOpen(false)
            // Le focus revient au micro qui l'a ouvert, que le navigateur le rende à la fermeture du dialogue ou non.
            microphoneButton.current?.focus()
          }}
          onWrite={() => {
            setVoiceOpen(false)
            setPopoteOpen(true)
          }}
        />
      )}
    </>
  )
}

/** Le gros micro de la barre, sans sa couleur. */
export const MICROPHONE =
  'grid size-12.5 shrink-0 cursor-pointer place-items-center rounded-pastille border-[length:var(--trait)] border-encre p-0 text-papier shadow-dur-petit focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre'

/** La place que la barre prend en bas de l'écran, à réserver sous le contenu pour qu'elle ne couvre jamais son dernier élément. */
export const TALK_BAR_CLEARANCE = 'pb-[calc(--spacing(24)+env(safe-area-inset-bottom))]'

/** Le bas d'une barre fixe d'un écran, posée juste au-dessus de celle-ci : 3,5 de marge, 16,5 de barre, 3 d'écart. */
export const ABOVE_TALK_BAR = 'bottom-[calc(--spacing(23)+env(safe-area-inset-bottom))]'
