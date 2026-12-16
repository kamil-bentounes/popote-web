/**
 * Le contenu, ou l'élément que l'écran désigne pour l'arrivée (`data-focus-arrivee`) : le titre qui dit ce qui vient de changer.
 * Le contenu prend le focus sans défiler : plus haut que l'écran, il serait aligné en haut, et le bandeau du réseau, posé au-dessus,
 * sortirait de la vue.
 */
export function focusArrival() {
  const content = document.getElementById('contenu')
  const arrival = content?.querySelector<HTMLElement>('[data-focus-arrivee]')
  if (arrival) arrival.focus()
  else content?.focus({ preventScroll: true })
}
