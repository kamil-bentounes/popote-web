import type { Section } from '../section'
import { NotificationsPanel, type NotificationGesture, type NotificationsPanelProps } from '../../notifications/NotificationsPanel'

const nothing = () => undefined

const panel = (props: Partial<NotificationsPanelProps> & Pick<NotificationsPanelProps, 'state'>) => (
  <NotificationsPanel ios={false} noDeviceLeft={false} askReceived={false} onGesture={nothing} onHowTo={nothing} onReceived={nothing} {...props} />
)

const busy = (state: NotificationsPanelProps['state'], gesture: NotificationGesture) => panel({ state, pending: gesture })

/**
 * La carte de cet appareil dans l'écran des notifications (spec « Foyer et réglages », § 6), un cas par état. Les sujets, la plage de
 * silence et les derniers envois lisent l'API : ils se voient dans l'écran, pas au banc.
 */
export const section: Section = {
  titre: 'Notifications',
  colonne: 320,
  cas: [
    { legende: 'iPhone dans un onglet : « installe d’abord Popote », et « Comment faire »', rendu: panel({ state: 'install-first' }) },
    { legende: 'Navigateur sans notifications', rendu: panel({ state: 'unsupported' }) },
    { legende: 'Notifications coupées côté serveur', rendu: panel({ state: 'unavailable' }) },
    { legende: '« Je te préviens ici ? » et « Activer »', rendu: panel({ state: 'ask' }) },
    { legende: 'À demander, la permission en cours : le bouton tourne', rendu: busy('ask', 'enable') },
    { legende: 'Coupées sur le dernier appareil : « Plus d’appareil activé. »', rendu: panel({ state: 'ask', noDeviceLeft: true }) },
    { legende: 'Refusées dans le téléphone : « Comment faire »', rendu: panel({ state: 'denied', ios: true }) },
    { legende: 'Activées ici : l’interrupteur et l’essai', rendu: panel({ state: 'active-here' }) },
    { legende: 'Activées ici, après un essai : « Reçu ? »', rendu: panel({ state: 'active-here', askReceived: true }) },
    { legende: 'Activées ici, la coupure en cours : l’essai attend', rendu: busy('active-here', 'disable') },
    { legende: 'À réactiver, sans plus aucun appareil', rendu: panel({ state: 'repair', noDeviceLeft: true }) },
  ],
}
