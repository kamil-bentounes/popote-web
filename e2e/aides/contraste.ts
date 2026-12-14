/** Le rapport de contraste WCAG de deux couleurs `rgb(r, g, b)` lues dans le style calculé. */
export function rapport(premiere: string, seconde: string): number {
  const luminance = (rgb: string) => {
    const [r, g, b] = (rgb.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((c) => Number(c) / 255)
    const lin = (c = 0) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
  }
  const [a, b] = [luminance(premiere), luminance(seconde)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
