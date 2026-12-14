/**
 * Une `ref` qui donne le focus à l'élément quand il se monte. Une seule fonction pour toute l'appli : React ne rappelle une `ref`
 * qu'à son changement, une flèche écrite dans le rendu reprendrait le focus à chaque rendu.
 */
export function focusOnMount(element: HTMLElement | null) {
  element?.focus()
}
