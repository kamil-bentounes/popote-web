import type { ReactNode, Ref, RefObject } from 'react'
import { today as texts } from '../textes/today'
import { BarShortcuts, PopoteHeading, PopoteThread, RequestForm } from './PopoteSheet'
import { useFollowThread } from './useFollowThread'
import { usePopoteView } from './usePopoteView'

const words = texts.popote

/**
 * Popote sur PC (spec § 9) : toujours ouverte, dans une colonne de 360 px à droite de l'écran, à la place de la barre et de sa
 * feuille. « Parle-moi » et sa ligne, le fil du jour, les raccourcis de la barre, le champ et le micro (`microphone`).
 * Rien ne la ferme : le bouton d'une réponse emmène vers l'écran, elle reste. Son champ ne prend pas le focus à l'arrivée : elle est
 * sur chaque écran, et le focus reste au contenu. La coque réserve sa largeur à droite du contenu (`POPOTE_CLEARANCE`).
 */
export function PopoteColumn({ ref, fieldRef, microphone }: { ref?: Ref<HTMLElement>; fieldRef?: RefObject<HTMLInputElement | null>; microphone: ReactNode }) {
  const view = usePopoteView(true)
  const end = useFollowThread(view)
  return (
    <section
      ref={ref}
      aria-label={words.column.name}
      className="fixed inset-y-0 right-0 z-20 flex w-90 flex-col gap-3 border-l-[length:var(--trait)] border-encre bg-papier px-4.5 pt-5.5 pb-[calc(--spacing(5.5)+env(safe-area-inset-bottom))]"
    >
      <PopoteHeading view={view} title={<h2 className="titre text-titre-s">{view.resting ? words.resting.title : words.column.title}</h2>} line={words.line} />
      <PopoteThread view={view} focusField={() => fieldRef?.current?.focus()} end={end} className="min-h-0 flex-auto overflow-y-auto py-1" />
      <BarShortcuts view={view} />
      <RequestForm ref={fieldRef} disabled={view.resting} onSend={view.send} className="flex items-center gap-2.5">
        {microphone}
      </RequestForm>
    </section>
  )
}
