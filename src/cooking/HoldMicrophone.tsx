import { useRef } from 'react'
import { kitchen as texts } from '../textes/kitchen'
import { MICROPHONE } from '../today/MicrophoneButton'
import { classes } from '../ui/classes'
import { Micro } from '../ui/icones'

interface HoldMicrophoneProps {
  listening: boolean
  press: () => void
  release: () => void
}

/**
 * Le gros micro, à garder sous le doigt : il écoute de l'appui au lâcher de ce doigt-là, un second doigt n'y change rien. Au clavier ou au
 * lecteur d'écran, l'appui est un clic sans pointeur : l'écoute se ferme seule après la phrase. Un appui long n'ouvre pas le menu.
 */
export function HoldMicrophone({ listening, press, release }: HoldMicrophoneProps) {
  const holder = useRef<number | null>(null)
  const lift = ({ pointerId }: { pointerId: number }) => {
    if (pointerId !== holder.current) return
    holder.current = null
    release()
  }
  return (
    <button
      type="button"
      aria-label={texts.voice.hold}
      onPointerDown={({ button, pointerId }) => {
        if (button !== 0 || holder.current !== null) return
        holder.current = pointerId
        press()
      }}
      onPointerUp={lift}
      onPointerCancel={lift}
      onPointerLeave={lift}
      onClick={({ detail }) => {
        if (detail === 0) press()
      }}
      onContextMenu={(event) => event.preventDefault()}
      className={classes(MICROPHONE, 'touch-none select-none', listening ? 'bg-tomate' : 'bg-ciel')}
    >
      <Micro className="size-6.5" />
    </button>
  )
}
