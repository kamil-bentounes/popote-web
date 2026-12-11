// Le seul appel réseau du service worker, exception écrite de la garde d'architecture : le client généré (`src/api/`) vit dans la page,
// le service worker n'y a pas accès. Il reprend les en-têtes que ce client pose (`src/api/client.ts`).

/** Le corps que l'API accepte : l'adresse et les deux clés, rien d'autre (`expirationTime` du navigateur ferait refuser la requête). */
function requestBody({ endpoint, keys }: PushSubscriptionJSON) {
  const p256dh = keys?.['p256dh']
  const auth = keys?.['auth']
  return endpoint && p256dh && auth ? { endpoint, keys: { p256dh, auth } } : null
}

/** Enregistre l'abonnement pour la session ; l'erreur ne cite jamais son adresse (elle vaut un secret). */
export async function registerSubscription(subscription: PushSubscription): Promise<void> {
  const body = requestBody(subscription.toJSON())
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
