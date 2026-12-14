import { etats } from './etats'

// Les phrases de l'écran « trop de demandes » : la seule source (amendement A3 du plan). Kamil les relit sur le banc.
const enUnePhrase = (duree: string) => `Trop de demandes. Réessaie dans ${duree}.`

export const limite = {
  titre: 'Trop de demandes',
  /** Sous le titre, tant qu'il faut attendre ; `duree` vient de `dureeLisible` (« 30 secondes », « 2 heures »). */
  reessaieDans: (duree: string) => `Réessaie dans ${duree}.`,
  /** À zéro, sous le titre comme dans la région annoncée. */
  prete: 'Tu peux réessayer.',
  /** La première des deux annonces : une seule fois, avec la durée du départ (le décompte, lui, n'est pas annoncé). */
  annonceDebut: enUnePhrase,
  /** La même limite dite en une phrase par un écran qui n'a pas l'état dédié (une bulle, une ligne sous un bouton). */
  enUnePhrase,
  reessayer: etats.reessayer,
  retourAccueil: etats.retourAccueil,
} as const

/** Les unités du temps, au singulier et au pluriel (le français range zéro et un au singulier : `Intl.PluralRules`). */
export const unites = {
  seconde: { one: 'seconde', other: 'secondes' },
  minute: { one: 'minute', other: 'minutes' },
  heure: { one: 'heure', other: 'heures' },
  et: 'et',
} as const
