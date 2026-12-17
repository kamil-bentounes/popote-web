import { onTestFinished, vi } from 'vitest'

// Ce que le navigateur focalise dans un dialogue qui s'ouvre, `tabindex` -1 compris.
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]'

/**
 * Le focus d'un navigateur autour d'une feuille modale, que happy-dom n'a pas : `showModal()` le pose sur le premier focalisable de la
 * feuille (ou celui marqué `autofocus`), la page derrière la feuille ouverte le refuse, et le corps de la feuille, devenu inerte quand
 * elle redescend, le perd (il tombe sur `body`).
 */
export function focusLikeBrowsers() {
  const showModal = HTMLDialogElement.prototype.showModal
  const opened = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (this: HTMLDialogElement) {
    showModal.call(this)
    ;(this.querySelector<HTMLElement>('[autofocus]') ?? this.querySelector<HTMLElement>(FOCUSABLE))?.focus()
  })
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
    opened.mockRestore()
  })
}
