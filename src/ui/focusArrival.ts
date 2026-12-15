/** Le contenu, ou l'élément que l'écran désigne pour l'arrivée (`data-focus-arrivee`) : le titre qui dit ce qui vient de changer. */
export function focusArrival() {
  const content = document.getElementById('contenu')
  ;(content?.querySelector<HTMLElement>('[data-focus-arrivee]') ?? content)?.focus()
}
