import { notifications as textes } from '../textes/notifications'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'

/** Les trois cas de « Comment faire » (spec § 6) : le refus dans le téléphone, l'iPhone sans l'appli installée, le mode Concentration. */
export type HowToTopic = 'denied' | 'install' | 'focus'

export interface HowToSheetProps {
  open: boolean
  topic: HowToTopic
  ios: boolean
  onClose: () => void
  afterClose?: () => void
}

export function HowToSheet({ open, topic, ios, onClose, afterClose }: HowToSheetProps) {
  const sheet = textes.howToSheet
  return (
    <Sheet open={open} onClose={onClose} afterClose={afterClose} title={textes.howTo}>
      <div className="mt-3 flex flex-col gap-3">
        {topic === 'denied' && (
          <>
            <p>{ios ? sheet.deniedIos : sheet.denied}</p>
            <p>{sheet.comeBack}</p>
          </>
        )}
        {topic === 'install' && (
          <>
            <ol className="flex list-decimal flex-col gap-1 pl-6">
              {sheet.installSteps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p>{sheet.notInSafari}</p>
          </>
        )}
        {topic === 'focus' && <p>{sheet.focus}</p>}
        <Button onClick={onClose}>{sheet.close}</Button>
      </div>
    </Sheet>
  )
}
