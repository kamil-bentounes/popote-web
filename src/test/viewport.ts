import type { Window } from 'happy-dom'

/** Les fenêtres des projets Playwright : le téléphone, d'où partent les essais (`setup.ts`), et le PC (spec du monde Cuisiner, § 15). */
export const PHONE = { width: 390, height: 844 }
export const PC = { width: 1440, height: 900 }

/** La fenêtre de happy-dom à cette taille : `matchMedia` la lit aussitôt (l'événement `change`, lui, ne part pas). */
export const resizeWindow = (viewport: { width: number; height: number }) => (window as unknown as Window).happyDOM.setViewport(viewport)
