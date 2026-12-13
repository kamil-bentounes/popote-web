/** Le navigateur fait suivre un glisser lâché d'un clic sur ce qui était sous le pointeur : il ne doit rien toucher. */
export function swallowNextClick() {
  const swallow = (click: MouseEvent) => {
    click.preventDefault()
    click.stopPropagation()
  }
  window.addEventListener('click', swallow, { capture: true, once: true })
  window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
}
