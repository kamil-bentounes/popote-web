import type { Ref } from 'react'
import { today as texts } from '../textes/today'
import { classes } from '../ui/classes'
import { Micro } from '../ui/icones'

/** Le gros micro de Popote, sans sa couleur. */
export const MICROPHONE =
  'grid size-12.5 shrink-0 cursor-pointer place-items-center rounded-pastille border-[length:var(--trait)] border-encre p-0 text-papier shadow-dur-petit focus-visible:outline-4 focus-visible:outline-offset-3 focus-visible:outline-encre'

/** Le micro bleu qui ouvre le mode vocal (spec § 7) : à côté de la barre, dans la feuille de Popote et dans sa colonne. */
export function MicrophoneButton({ ref, disabled = false, onClick }: { ref?: Ref<HTMLButtonElement>; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={texts.talkBar.microphone}
      disabled={disabled}
      onClick={onClick}
      className={classes(MICROPHONE, 'bg-ciel disabled:cursor-not-allowed disabled:bg-lilas-pale disabled:text-gris disabled:shadow-none')}
    >
      <Micro className="size-6.5" />
    </button>
  )
}
