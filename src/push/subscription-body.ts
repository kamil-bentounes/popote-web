/**
 * Le corps que l'API accepte à l'enregistrement d'un abonnement : l'adresse et les deux clés, rien d'autre (l'`expirationTime` du
 * navigateur ferait refuser la requête). `null` si l'une manque. Partagé par la page et le service worker.
 */
export function subscriptionBody({ endpoint, keys }: PushSubscriptionJSON) {
  const p256dh = keys?.['p256dh']
  const auth = keys?.['auth']
  return endpoint && p256dh && auth ? { endpoint, keys: { p256dh, auth } } : null
}
