import { isHttpsAddress } from '../../api/ressources/budget-bank'

/** Le seul geste qui quitte Popote : une navigation de premier niveau (jamais un cadre). Un objet, pour que les tests l'observent. */
export const browser = {
  assign: (address: string) => window.location.assign(address),
}

/** Part chez la banque si l'adresse rendue par l'API est en `https` ; sinon n'y va pas et le dit (`false`). */
export function goToBank(address: unknown): boolean {
  if (!isHttpsAddress(address)) return false
  browser.assign(address)
  return true
}
