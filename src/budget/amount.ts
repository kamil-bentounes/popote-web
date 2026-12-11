// La seule façon d'écrire un montant (spec du monde Budget, § 6) : l'API les rend en centimes, l'écran ne les calcule pas.
// Un montant rond s'écrit sans centimes (« 299 € »), un autre avec ses deux chiffres (« 379,30 € »).
const format = (style: 'currency' | 'decimal', digits: 0 | 2) =>
  new Intl.NumberFormat('fr-FR', { style, currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits })

const FORMATS = {
  currency: { round: format('currency', 0), withCents: format('currency', 2) },
  decimal: { round: format('decimal', 0), withCents: format('decimal', 2) },
}

function write(cents: number, style: keyof typeof FORMATS): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`Montant en centimes invalide : ${cents}`)
  const formats = FORMATS[style]
  return (cents % 100 === 0 ? formats.round : formats.withCents).format(cents / 100)
}

/** « 299 € », « 379,30 € ». */
export const formatAmount = (cents: number): string => write(cents, 'currency')

/** « 262 », « 262,40 » : le dépensé d'un poste, que suit « / 500 € ». */
export const formatNumber = (cents: number): string => write(cents, 'decimal')

/**
 * « −63,40 € », « +691,00 € » : une opération de la banque, toujours avec ses centimes (spec du monde Budget, § 8). L'API rend le
 * montant positif et le sens à part : le signe est écrit, jamais calculé.
 */
export function formatSignedAmount(cents: number, direction: 'debit' | 'credit'): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`Montant en centimes invalide : ${cents}`)
  return `${direction === 'debit' ? '\u2212' : '+'}${FORMATS.currency.withCents.format(cents / 100)}`
}
