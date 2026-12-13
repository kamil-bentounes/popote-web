import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { pushDeliveriesOptions } from '../api/ressources/push'
import { phraseDErreur } from '../etats/phrase-erreur'
import { notifications as textes } from '../textes/notifications'
import { Block } from '../ui/Block'

const sentAt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })

/** « Les derniers envois » de cet appareil : le jour, l'heure et le sujet, jamais le texte (spec § 6). */
export function Deliveries({ subscriptionId }: { subscriptionId: string }) {
  const headingId = useId()
  const { data, error } = useQuery(pushDeliveriesOptions(subscriptionId))
  return (
    <Block as="section" aria-labelledby={headingId} className="flex flex-col gap-2 px-4 py-3">
      <h2 id={headingId} className="titre text-titre-s">
        {textes.deliveriesHeading}
      </h2>
      {error !== null && <p className="text-erreur">{phraseDErreur(error).phrase}</p>}
      {data?.items.length === 0 && <p>{textes.noDeliveries}</p>}
      {data !== undefined && data.items.length > 0 && (
        <ul aria-labelledby={headingId} className="flex flex-col gap-1">
          {data.items.map((delivery, index) => (
            // Deux envois peuvent partager l'instant et le sujet : la position les distingue
            <li key={`${delivery.sent_at}-${index}`}>
              <time dateTime={delivery.sent_at}>{sentAt.format(new Date(delivery.sent_at))}</time> · {textes.deliverySubjects[delivery.subject]}
            </li>
          ))}
        </ul>
      )}
    </Block>
  )
}
