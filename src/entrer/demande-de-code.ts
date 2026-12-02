/**
 * Le code que la personne attend, gardé EN MÉMOIRE seulement : son adresse et l'identifiant de la demande partent avec le code à six chiffres
 * (`POST /api/v1/sessions`). Rien n'est écrit dans l'adresse de la page ni dans le navigateur (spec « Entrer », § 4.2 ; règle de
 * `architecture.test.ts`). Un rechargement de la page l'oublie : l'écran du code renvoie alors à la porte.
 */
export interface DemandeDeCode {
  email: string
  codeRequestId: string
  /** Les secondes avant qu'une nouvelle demande remplace le code (`resend_after_s`). */
  renvoiApresS: number
}

let courante: DemandeDeCode | undefined

export const demandeDeCode = (): DemandeDeCode | undefined => courante
export const retiensLaDemande = (demande: DemandeDeCode): void => {
  courante = demande
}
export const oublieLaDemande = (): void => {
  courante = undefined
}
