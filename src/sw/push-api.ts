import { subscriptionBody } from '../push/subscription-body'

// Le seul appel réseau du service worker, exception écrite de la garde d'architecture : le client généré (`src/api/`) vit dans la page,
// le service worker n'y a pas accès. Il reprend les en-têtes que ce client pose (`src/api/client.ts`).

/** Enregistre l'abonnement pour la session ; l'erreur ne cite jamais son adresse (elle vaut un secret). */
export async function registerSubscription(subscription: PushSubscription): Promise<void> {
  const body = subscriptionBody(subscription.toJSON())
  if (!body) throw new Error('abonnement incomplet : ni adresse ni clés à enregistrer')
  const response = await fetch('/api/v1/me/push-subscriptions', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Popote-Client': 'web', 'Idempotency-Key': `"${crypto.randomUUID()}"` },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`enregistrement de l'abonnement refusé : ${response.status}`)
}
