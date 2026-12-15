import { onTestFinished, vi } from 'vitest'

/**
 * Le focus d'un navigateur autour d'une feuille modale, que happy-dom n'a pas : la page derrière la feuille ouverte refuse le focus, et
 * le corps de la feuille, devenu inerte quand elle redescend, le perd (il tombe sur `body`).
 */
export function focusLikeBrowsers() {
  const focus = HTMLElement.prototype.focus
  const refused = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
    const modals = [...document.querySelectorAll('dialog[open]')]
    if (this.closest('[inert]') !== null || (modals.length > 0 && !modals.some((modal) => modal.contains(this)))) return
    focus.call(this, options)
  })
  const inert = new MutationObserver(() => {
    const focused = document.activeElement
    if (focused instanceof HTMLElement && focused.closest('[inert]') !== null) focused.blur()
  })
  inert.observe(document.body, { subtree: true, attributeFilter: ['inert'] })
  onTestFinished(() => {
    inert.disconnect()
    refused.mockRestore()
  })
}
