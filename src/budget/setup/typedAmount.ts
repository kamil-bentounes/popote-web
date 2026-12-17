import { budgetSetup as texts } from '../../textes/budget-setup'

const AMOUNT_MAX_CENTS = 9_999_900
// Des euros, groupés ou non par des espaces (ordinaires ou insécables, comme les écrit `Intl`), une virgule et un ou deux chiffres
// de centimes peut-être, puis « € » peut-être. Le point n'est pas lu : « 2.600 » se lirait 2,60 € ou 2 600 € selon l'habitude.
const AMOUNT = /^(\d+(?:[ \u00a0\u202f]\d{3})*)(?:,(\d{1,2}))?\s*€?$/

function parseAmount(text: string, minCents: number): number | null {
  const match = AMOUNT.exec(text.trim())
  if (match === null) return null
  const [, euros = '', cents = ''] = match
  const total = Number(euros.replace(/\D/g, '')) * 100 + Number(cents.padEnd(2, '0'))
  return total >= minCents && total <= AMOUNT_MAX_CENTS ? total : null
}

/**
 * Un revenu net par mois tapé (« 2 600 », « 2 600,00 € »), en centimes, ou `null` hors des euros entiers de 0 à 99 999 € (spec du
 * monde Budget, § 5.1 ; la règle de l'API). Seule la saisie se lit ici : le revenu affiché vient de l'API.
 */
export function parseIncome(text: string): number | null {
  const cents = parseAmount(text, 0)
  return cents !== null && cents % 100 === 0 ? cents : null
}

/** Le montant d'une charge, par période (« 60 », « 62,50 € »), en centimes, ou `null` hors de 0,01 à 99 999 € (§ 5.2 ; l'API). */
export const parseCharge = (text: string): number | null => parseAmount(text, 1)

// Un ou deux chiffres après le point ne peuvent être que des centimes (« 78.40 », le point du pavé numérique) ; trois restent illisibles.
const DECIMAL_POINT = /^(\d+(?:[ \u00a0\u202f]\d{3})*)\.(\d{1,2}\s*€?)$/

/** Un montant de charge tapé avec un point pour les centimes (« 78.40 »), réécrit avec la virgule (« 78,40 ») s'il se lit alors. */
export function withDecimalComma(text: string): string | null {
  const fixed = text.trim().replace(DECIMAL_POINT, '$1,$2')
  return fixed !== text.trim() && parseCharge(fixed) !== null ? fixed : null
}

// Après la virgule, trois chiffres ou plus ne peuvent être que des centimes de trop (« 1150,005 »).
const EXTRA_DECIMALS = /^(\d+(?:[ \u00a0\u202f]\d{3})*,\d{2})\d+\s*€?$/

/**
 * Ce que dit le champ d'un montant de charge refusé : d'écrire la virgule, si c'est un point qui manque, qu'il y a trop de centimes,
 * si le montant se lit sans eux, sinon les bornes.
 */
export function chargeAmountError(text: string): string {
  const fixed = withDecimalComma(text)
  if (fixed !== null) return texts.line.decimalComma(fixed)
  const [, twoDecimals] = EXTRA_DECIMALS.exec(text.trim()) ?? []
  return twoDecimals !== undefined && parseCharge(twoDecimals) !== null ? texts.line.twoDecimals : texts.line.invalid
}
