const INCOME_MAX_CENTS = 9_999_900
// Des euros, groupés ou non par des espaces (ordinaires ou insécables, comme les écrit `Intl`), une virgule et un ou deux chiffres
// de centimes peut-être, puis « € » peut-être. Le point n'est pas lu : « 2.600 » se lirait 2,60 € ou 2 600 € selon l'habitude.
const INCOME = /^(\d+(?:[ \u00a0\u202f]\d{3})*)(?:,(\d{1,2}))?\s*€?$/

/**
 * Un revenu net par mois tapé (« 2 600 », « 2 134,56 € »), en centimes, ou `null` hors de 0 à 99 999 € (spec du monde Budget,
 * § 5.1 ; la borne de l'API). Seule la saisie se lit ici : le revenu affiché vient de l'API.
 */
export function parseIncome(text: string): number | null {
  const match = INCOME.exec(text.trim())
  if (match === null) return null
  const [, euros = '', cents = ''] = match
  const total = Number(euros.replace(/\D/g, '')) * 100 + Number(cents.padEnd(2, '0'))
  return total <= INCOME_MAX_CENTS ? total : null
}
