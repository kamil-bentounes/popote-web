/** Une feuille ouverte, même en train de redescendre, garde la main : la page derrière elle est inerte et refuse le focus. */
export const anySheetOpen = () => document.querySelector('dialog[open]') !== null

/** Le focus est tombé : sur la page, avec l'élément qui l'avait et qui est parti, ou resté dans une feuille fermée. */
export function focusLost() {
  const focused = document.activeElement
  return focused === null || focused === document.body || focused.closest('dialog') !== null
}
