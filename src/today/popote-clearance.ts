/**
 * La place que Popote (`TalkBar`) prend à côté du contenu des écrans connectés, à lui réserver : la barre en bas sur un téléphone,
 * la colonne à droite sur PC. Les `min-[900px]:` de ce fichier sont le seuil de `useWideScreen`.
 */
export const POPOTE_CLEARANCE = 'pb-[calc(--spacing(24)+env(safe-area-inset-bottom))] min-[900px]:pr-90 min-[900px]:pb-0'

/** La place de la barre seule, à réserver sous son contenu par l'écran qui la garde sur PC (`alwaysBar` : la cuisine, le menu proposé). */
export const TALK_BAR_CLEARANCE = 'pb-[calc(--spacing(24)+env(safe-area-inset-bottom))]'

/** Le bas d'un bouton collant d'un écran qui garde la barre sur PC (`alwaysBar`) : juste au-dessus d'elle, sur un téléphone comme sur PC. */
export const ABOVE_TALK_BAR = 'bottom-[calc(--spacing(23)+env(safe-area-inset-bottom))]'

/**
 * Le bas d'une barre d'un écran, fixe ou collante, pour que Popote ne la couvre pas. Sur un téléphone, juste au-dessus de la barre
 * de Popote : 3,5 de marge, 16,5 de barre, 3 d'écart. Sur PC, la colonne laisse le bas libre : 3,5 de marge.
 */
export const ABOVE_POPOTE = 'bottom-[calc(--spacing(23)+env(safe-area-inset-bottom))] min-[900px]:bottom-[calc(--spacing(3.5)+env(safe-area-inset-bottom))]'

/**
 * Le fond, sous une barre collante posée à `ABOVE_POPOTE`, jusqu'au bas de l'écran : ce qui défile derrière ne se voit ni dans l'écart
 * entre elle et la barre de Popote, ni sous cette barre, ni sur PC entre elle et le bas de l'écran. Derrière la barre (`-z-10` dans son
 * contexte d'empilement, `z-20`), il laisse voir son ombre.
 */
export const BELOW_A_BAR_ABOVE_POPOTE =
  "after:absolute after:inset-x-0 after:top-full after:-z-10 after:h-[calc(--spacing(23)+env(safe-area-inset-bottom))] after:bg-creme after:content-[''] min-[900px]:after:h-[calc(--spacing(3.5)+env(safe-area-inset-bottom))]"

/** Le bord droit d'une barre fixe d'un écran, posée à 3,5 du bord : sur PC, à 3,5 de la colonne de Popote. */
export const LEFT_OF_POPOTE = 'min-[900px]:right-93.5'
