import type { Appareil } from '../api/ressources/appareils'
import { compte as textes } from '../textes/compte'

export const estUnTelephone = (os: Appareil['os']): boolean => os === 'android' || os === 'ios'

/** « Ce téléphone » pour celui-ci, « Chrome sur Windows » pour les autres : ce que la personne reconnaît, jamais une adresse ni un lieu. */
export function nomDeLAppareil({ current, browser, os }: Pick<Appareil, 'current' | 'browser' | 'os'>): string {
  if (!current) return textes.surSysteme(textes.navigateurs[browser], textes.systemes[os])
  if (os === 'autre') return textes.cetAppareil
  return estUnTelephone(os) ? textes.ceTelephone : textes.cetOrdinateur
}

/** Le début du jour de `date`, à l'heure de l'appareil : on compte en jours du calendrier, pas en tranches de 24 h. */
const minuit = (date: Date): number => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** « aujourd'hui à 9 h 05 », « hier à 19 h 40 », « il y a 12 jours » : ce que la personne lit d'un instant passé. */
export function derniereActivite(vu: Date, maintenant: Date): string {
  // Arrondi : un jour du calendrier dure 23 ou 25 h aux changements d'heure.
  const jours = Math.round((minuit(maintenant) - minuit(vu)) / 86_400_000)
  const heure = textes.heure(vu.getHours(), vu.getMinutes())
  if (jours <= 0) return textes.aujourdhui(heure)
  return jours === 1 ? textes.hier(heure) : textes.ilYA(jours)
}

/**
 * La ligne sous le nom : le système pour celui-ci (sa dernière activité, c'est maintenant), la dernière activité pour les autres ; puis
 * « empreinte activée » quand la session a été ouverte par une clé.
 */
export function detailDeLAppareil(appareil: Appareil, maintenant: Date): string {
  const debut = appareil.current ? (appareil.os === 'autre' ? undefined : textes.systemes[appareil.os]) : derniereActivite(new Date(appareil.last_seen_at), maintenant)
  return [debut, appareil.opened_with === 'cle' ? textes.empreinteActivee : undefined].filter((partie) => partie !== undefined).join(', ')
}

/** Celui-ci d'abord, puis le plus récemment actif. */
export const rangeLesAppareils = (appareils: readonly Appareil[]): Appareil[] =>
  appareils.toSorted((a, b) => Number(b.current) - Number(a.current) || Date.parse(b.last_seen_at) - Date.parse(a.last_seen_at))
