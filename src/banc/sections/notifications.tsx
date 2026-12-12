import type { Section } from '../section'
import { NotificationsPanel, WorldSwitches, type NotificationGesture, type NotificationsPanelProps } from '../../notifications/NotificationsPanel'

const nothing = () => undefined

const panel = (props: Partial<NotificationsPanelProps> & Pick<NotificationsPanelProps, 'state'>) => (
  <NotificationsPanel ios={false} testSent={false} onGesture={nothing} {...props} />
)

const busy = (state: NotificationsPanelProps['state'], gesture: NotificationGesture) => panel({ state, pending: gesture })

/**
 * L'écran des notifications (N12) : le bloc de cet appareil, un cas par état, puis les réglages par monde. Sans pendant dans
 * `reference.html` : la session design en dessinera la place dans les réglages.
 */
export const section: Section = {
  titre: 'Notifications',
  colonne: 320,
  cas: [
    { legende: 'iPhone dans un onglet : les trois étapes pour installer Popote', rendu: panel({ state: 'install-first', ios: true }) },
    { legende: 'Navigateur sans notifications', rendu: panel({ state: 'unsupported' }) },
    { legende: 'Notifications coupées côté serveur', rendu: panel({ state: 'unavailable' }) },
    { legende: 'À demander : « Activer sur cet appareil »', rendu: panel({ state: 'ask' }) },
    { legende: 'À demander, la permission en cours : le bouton tourne', rendu: busy('ask', 'enable') },
    { legende: 'Refusées sur iPhone : le chemin des Réglages d’iOS', rendu: panel({ state: 'denied', ios: true }) },
    { legende: 'Refusées ailleurs : les réglages du navigateur', rendu: panel({ state: 'denied' }) },
    { legende: 'Actives ici : l’essai et la désactivation', rendu: panel({ state: 'active-here' }) },
    { legende: 'Actives ici, après un essai : « Rien reçu ? »', rendu: panel({ state: 'active-here', testSent: true }) },
    { legende: 'Actives ici, la désactivation en cours : l’essai attend', rendu: busy('active-here', 'disable') },
    { legende: 'À réparer : « Réactiver »', rendu: panel({ state: 'repair' }) },
    { legende: 'Aucun monde réglable : « Rien à régler pour l’instant »', rendu: <WorldSwitches settings={[]} onToggle={nothing} /> },
    {
      legende: 'Un interrupteur par monde, actif ou non, l’un en cours',
      rendu: (
        <WorldSwitches
          settings={[
            { world: 'budget', enabled: true },
            { world: 'fridge', enabled: false },
            { world: 'week', enabled: true },
            { world: 'household', enabled: false },
          ]}
          pending="week"
          onToggle={nothing}
        />
      ),
    },
  ],
}
